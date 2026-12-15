'use strict';
// Модель состояния: сессии (из файлов + хуков), текущее действие, субагенты, вопросы.
// Без зависимостей от Electron — покрыта тестами.
const path = require('path');
const { EventEmitter } = require('events');
const { skipAssignments, cleanPrompt } = require('./textutil');
const { cleanReply } = require('./transcript');

const AGENT_TOOLS = new Set(['Task', 'Agent']);
const QUESTION_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const HOOK_ONLY_TTL_MS = 30 * 60 * 1000;   // сессия без файла живёт, пока шлёт события
const HOOK_BUSY_TTL_MS = 10 * 60 * 1000;
// Фоновый запуск: tool_input.run_in_background или ответ вида «Async agent launched … agentId: …».
function isBackgroundLaunch(ev) {
  const ti = ev.tool_input || {};
  if (ti.run_in_background === true) return true;
  const r = ev.tool_response;
  if (r && typeof r === 'object' && (r.isAsync === true || r.status === 'async_launched')) return true;
  return /async agent launched|running in (the )?background/i.test(typeof r === 'string' ? r : JSON.stringify(r || ''));
}
function launchedAgentId(r) {
  if (r && typeof r === 'object' && typeof r.agentId === 'string') return r.agentId;
  const m = /agentId:\s*([\w-]+)/.exec(typeof r === 'string' ? r : JSON.stringify(r || ''));
  return m ? m[1] : '';
}

const AGENT_TTL_MS = 3 * 60 * 60 * 1000;
const ACTIONS_KEPT = 20;    // кольцевой буфер действий на сессию (AC-12)
const ACTIONS_SHOWN = 5;

// PostToolUse: у некоторых инструментов ошибка приходит в tool_response, а не отдельным событием.
function isErrorResponse(r) {
  return !!(r && typeof r === 'object' && (r.is_error === true || r.success === false || r.interrupted === true));
}

function str(v) { return typeof v === 'string' ? v : ''; }
function oneLine(s, max = 400) {
  const t = str(s).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// Что именно делает инструмент: команда, файл, URL…
function describeTool(name, input) {
  const i = input && typeof input === 'object' ? input : {};
  switch (name) {
    case 'Bash': return oneLine(skipAssignments(str(i.command)));
    case 'PowerShell': return oneLine(i.command);
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': return str(i.file_path);
    case 'NotebookEdit': return str(i.notebook_path);
    case 'WebFetch': return str(i.url);
    case 'WebSearch': return oneLine(i.query);
    case 'Glob': case 'Grep': return oneLine(i.pattern);
    case 'Task': case 'Agent': return oneLine(i.description);
    case 'AskUserQuestion': {
      const q = Array.isArray(i.questions) && i.questions[0];
      return oneLine((q && q.question) || i.question);
    }
    case 'ExitPlanMode': return oneLine(i.plan, 300);
    default: {
      for (const v of Object.values(i)) if (typeof v === 'string' && v.trim()) return oneLine(v);
      return '';
    }
  }
}

// Ключ строки заголовка карточки (design/i18n). Тексты переводит renderer.
function permissionTitle(tool) {
  if (tool === 'Bash' || tool === 'PowerShell') return 'q.allowCommand';
  if (['Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) return 'q.editFile';
  if (tool === 'Write') return 'q.writeFile';
  if (tool === 'WebFetch') return 'q.openUrl';
  return 'q.allowTool';
}

function displayTool(name) {
  const m = /^mcp__(.+?)__(.+)$/.exec(name || '');
  return m ? `${m[1]}·${m[2]}` : (name || '');
}

class WidgetState extends EventEmitter {
  constructor() {
    super();
    this.files = [];              // результат readSessions
    this.hook = new Map();        // sessionId -> { cwd, busy, tool, lastEventAt, ended, startedAt }
    this.agents = new Map();      // tool_use_id -> agent
    this.questions = new Map();   // id -> question
    this.hostLabels = new Map();  // pid -> {label, kind}
    this.seq = 0;
    this.panelOpen = false;
    this.done = new Map();        // sessionId -> { at, prompt } — «Claude закончил», не просмотрено
    this.seenDone = new Map();    // просмотрено в открытой панели: держим строку первой до сворачивания
    this.workStart = new Map();   // sessionId -> когда началась текущая работа (для «Claude закончил, N мин»)
    this.lastPrompt = new Map();  // sessionId -> последний prompt из UserPromptSubmit
    this.stats = { events: 0, permissions: 0, lastEventAt: 0, lastEvent: null, byName: {} };  // диагностика: доходят ли хуки
    this.replies = new Map();     // sessionId -> { text, at } — последний ответ Claude (до следующего запроса)
    this.actions = new Map();     // sessionId -> [{ id, tool, detail, startedAt, endedAt, ok }] — последние ACTIONS_KEPT
  }

  _hs(sid, cwd) {
    let h = this.hook.get(sid);
    if (!h) { h = { cwd: cwd || '', busy: false, tool: null, lastEventAt: 0, ended: false, startedAt: Date.now() }; this.hook.set(sid, h); }
    if (cwd) h.cwd = cwd;
    h.lastEventAt = Date.now();
    return h;
  }

  _changed() { this.emit('change'); }

  // Сессия закончила работу (busy → idle). Отмечаем, только если панель закрыта.
  _finished(sid) {
    const started = this.workStart.get(sid);
    this.workStart.delete(sid);
    if (!sid || this.panelOpen) return;
    const first = !this.done.has(sid);
    const prompt = this.lastPrompt.get(sid) || null;
    this.done.set(sid, { at: Date.now(), prompt });
    // Событие для системного уведомления (DEV-29): один раз на завершение.
    if (first) {
      const h = this.hook.get(sid);
      const f = this.files.find((x) => x.sessionId === sid);
      this.emit('finished', { sessionId: sid, cwd: (f && f.cwd) || (h && h.cwd) || '', prompt: prompt && prompt.text, durationMs: started ? Date.now() - started : null });
    }
  }

  _markWork(sid) { if (sid && !this.workStart.has(sid)) this.workStart.set(sid, Date.now()); }

  _unfinish(sid) { this.done.delete(sid); this.seenDone.delete(sid); }

  // Наведение/раскрытие: галочки снимаются, строки остаются первыми до сворачивания.
  setPanelOpen(open) {
    this.panelOpen = !!open;
    if (open) {
      if (!this.done.size) return;
      for (const [sid, d] of this.done) this.seenDone.set(sid, d);
      this.done.clear();
    } else {
      if (!this.seenDone.size) return;
      this.seenDone.clear();
    }
    this._changed();
  }

  setFiles(list) {
    const prevStatus = new Map(this.files.map((f) => [f.pid, f]));
    for (const f of list) {
      const p = prevStatus.get(f.pid);
      if (!p || p.sessionId !== f.sessionId) continue;
      if (p.status === 'busy' && f.status === 'idle') {
        this._finished(f.sessionId);
        // Прервали (Esc) — Stop не приходит; не оставляем «занято», инструмент и вопросы-уведомления висеть.
        const h = this.hook.get(f.sessionId);
        if (h) { h.busy = false; h.tool = null; }
        this._clearInfoQuestions(f.sessionId);
      }
      if (f.status === 'busy') { this._unfinish(f.sessionId); this._markWork(f.sessionId); }
    }
    const prev = JSON.stringify(this.files);
    this.files = list;
    // Сессии, чьи процессы закончились: убрать их агентов и вопросы-уведомления.
    const liveIds = new Set(list.map((s) => s.sessionId).filter(Boolean));
    let dirty = prev !== JSON.stringify(list);
    for (const [sid, h] of this.hook) {
      const expired = !liveIds.has(sid) && (h.ended || Date.now() - h.lastEventAt > HOOK_ONLY_TTL_MS);
      if (expired) { this._dropSession(sid); dirty = true; }
    }
    for (const [id, a] of this.agents) {
      if (Date.now() - a.startedAt > AGENT_TTL_MS) { this.agents.delete(id); dirty = true; }
    }
    if (dirty) this._changed();
  }

  _knownInFiles(sid) { return this.files.some((f) => f.sessionId === sid); }

  _dropSession(sid) {
    this.hook.delete(sid);
    this.workStart.delete(sid);
    this.done.delete(sid); this.seenDone.delete(sid); this.lastPrompt.delete(sid); this.actions.delete(sid); this.replies.delete(sid);
    for (const [id, a] of this.agents) if (a.sessionId === sid) this.agents.delete(id);
    for (const [id, q] of this.questions) if (q.sessionId === sid && q.kind !== 'permission') this.questions.delete(id);
  }

  _actionStart(sid, tuid, tool, detail) {
    if (!tool) return;
    let list = this.actions.get(sid);
    if (!list) { list = []; this.actions.set(sid, list); }
    list.push({ id: tuid || `a${++this.seq}`, tool, detail, startedAt: Date.now(), endedAt: null, ok: null });
    if (list.length > ACTIONS_KEPT) list.splice(0, list.length - ACTIONS_KEPT);
  }

  _actionEnd(sid, tuid, tool, ok) {
    const list = this.actions.get(sid);
    if (!list) return;
    // по tool_use_id, иначе — последнее незавершённое действие того же инструмента
    let a = tuid ? list.find((x) => x.id === tuid) : null;
    if (!a) a = [...list].reverse().find((x) => x.endedAt == null && (!tool || x.tool === tool));
    if (!a || a.endedAt != null) return;
    a.endedAt = Date.now();
    a.ok = !!ok;
  }

  // Последние действия сессии, новые первыми.
  recentActions(sid, n = ACTIONS_SHOWN) {
    const list = this.actions.get(sid) || [];
    return list.slice(-n).reverse().map((a) => ({ ...a, tool: displayTool(a.tool) }));
  }

  _clearInfoQuestions(sid, exceptToolUseId) {
    let n = 0;
    for (const [id, q] of this.questions) {
      if (q.sessionId === sid && q.kind !== 'permission' && (!exceptToolUseId || q.toolUseId !== exceptToolUseId)) { this.questions.delete(id); n++; }
    }
    return n;
  }

  // Событие от хука (POST /event).
  handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    const name = str(ev.hook_event_name);
    const sid = str(ev.session_id);
    this.stats.events++; this.stats.lastEventAt = Date.now(); this.stats.lastEvent = name;
    this.stats.byName[name] = (this.stats.byName[name] || 0) + 1;
    if (!sid) return;
    const h = this._hs(sid, str(ev.cwd));
    if (typeof ev.provider === 'string' && ev.provider) h.provider = ev.provider;
    const tool = str(ev.tool_name);
    const tuid = str(ev.tool_use_id);
    switch (name) {
      case 'SessionStart':
        h.ended = false; h.busy = false; h.tool = null;
        break;
      case 'UserPromptSubmit':
        h.busy = true; h.tool = null;
        this.workStart.set(sid, Date.now());
        this._unfinish(sid);
        this.replies.delete(sid);
        if (typeof ev.prompt === 'string') {
          const p = cleanPrompt(ev.prompt);
          // служебная обёртка без текста — оставляем прежний настоящий запрос
          if (p) this.lastPrompt.set(sid, { text: oneLine(p.text, 300), from: p.from });
        }
        this._clearInfoQuestions(sid);
        break;
      case 'PreToolUse':
        h.busy = true;
        this._markWork(sid);
        this._clearInfoQuestions(sid, tuid);
        h.tool = { name: tool, detail: describeTool(tool, ev.tool_input), startedAt: Date.now(), toolUseId: tuid };
        this._actionStart(sid, tuid, tool, h.tool.detail);
        if (AGENT_TOOLS.has(tool) && tuid) {
          const ti = ev.tool_input || {};
          this.agents.set(tuid, {
            id: tuid, sessionId: sid,
            type: str(ti.subagent_type) || 'general-purpose',
            description: oneLine(ti.description, 200) || oneLine(ti.prompt, 120),
            startedAt: Date.now(),
          });
        }
        if (QUESTION_TOOLS.has(tool)) {
          const id = `q${++this.seq}`;
          this.questions.set(id, {
            id, kind: 'question', sessionId: sid, toolUseId: tuid, tool,
            title: tool === 'ExitPlanMode' ? 'q.planTitle' : 'q.waiting',
            subject: describeTool(tool, ev.tool_input), createdAt: Date.now(),
          });
        }
        break;
      case 'PostToolUse':
      case 'PostToolUseFailure':
        // Фоновый агент: PostToolUse приходит сразу после запуска, а работает он дальше —
        // если SubagentStart уже привязан к карточке, убирает её только SubagentStop.
        if (tuid && this.agents.has(tuid)) {
          const a = this.agents.get(tuid);
          if (isBackgroundLaunch(ev)) {
            // запуск в фоне: хук SubagentStart может прийти позже или вовсе не прийти — карточку не убираем
            a.background = true;
            const rid = launchedAgentId(ev.tool_response);
            if (rid && !a.agentId) a.agentId = rid;
          } else if (!a.agentId) this.agents.delete(tuid);
        }
        this._actionEnd(sid, tuid, tool, ev.hook_event_name !== 'PostToolUseFailure' && !isErrorResponse(ev.tool_response));
        for (const [id, q] of this.questions) if (q.toolUseId && q.toolUseId === tuid) this.questions.delete(id);
        if (h.tool && (!tuid || h.tool.toolUseId === tuid)) h.tool = null;
        break;
      case 'Notification': {
        const type = str(ev.notification_type);
        const msg = oneLine(ev.message, 300);
        if (type === 'idle_prompt' || /waiting for your input/i.test(msg)) break;
        const hasPerm = [...this.questions.values()].some((q) => q.sessionId === sid && q.kind === 'permission');
        if (hasPerm) break;
        this._clearInfoQuestions(sid);
        const id = `n${++this.seq}`;
        this.questions.set(id, {
          id, kind: 'notification', sessionId: sid, tool: type || 'Notification',
          title: 'q.waiting', subject: msg, createdAt: Date.now(),
        });
        break;
      }
      case 'Stop':
        if (typeof ev.last_assistant_message === 'string') this.setReply(sid, ev.last_assistant_message);
        else if (typeof ev.transcript_path === 'string' && ev.transcript_path) this.emit('reply-needed', { sessionId: sid, transcriptPath: ev.transcript_path });
        if (h.busy && !this.done.has(sid)) this._finished(sid);
        h.busy = false; h.tool = null;
        this._clearInfoQuestions(sid);
        break;
      case 'SubagentStart': {
        const aid = str(ev.agent_id);
        if (!aid) break;
        const type = str(ev.agent_type) || 'general-purpose';
        // привязать к карточке из PreToolUse (та же сессия, ещё без agent_id), иначе завести новую
        let a = [...this.agents.values()].find((x) => x.sessionId === sid && x.agentId === aid)
          || [...this.agents.values()].find((x) => x.sessionId === sid && !x.agentId);
        if (!a) {
          a = { id: aid, sessionId: sid, description: '', startedAt: Date.now() };
          this.agents.set(aid, a);
        }
        a.agentId = aid;
        a.type = type;
        break;
      }
      case 'SubagentStop': {
        const aid = str(ev.agent_id);
        for (const [id, a] of this.agents) {
          if (a.sessionId === sid && ((aid && a.agentId === aid) || (!aid && a.type === str(ev.agent_type)))) { this.agents.delete(id); break; }
        }
        break;
      }
      case 'SessionEnd':
        h.ended = true;
        this._dropSession(sid);
        break;
      default:
        return;
    }
    this._changed();
  }

  // Ответ Claude на последний запрос (из хука Stop или из транскрипта).
  setReply(sid, text) {
    const t = cleanReply(text);
    if (!sid || !t || !this.hook.has(sid)) return false;
    const prev = this.replies.get(sid);
    if (prev && prev.text === t) return false;
    this.replies.set(sid, { text: t, at: Date.now() });
    this._changed();
    return true;
  }

  // Запрос разрешения (POST /permission).
  addPermission({ id, payload, expiresAt, createdAt }) {
    const sid = str(payload.session_id);
    const tool = str(payload.tool_name);
    this.stats.permissions++;
    if (sid) {
      const h = this._hs(sid, str(payload.cwd));
      if (typeof payload.provider === 'string' && payload.provider) h.provider = payload.provider;
      h.busy = true;
      this._clearInfoQuestions(sid);
    }
    this.questions.set(id, {
      id, kind: 'permission', sessionId: sid, tool, provider: str(payload.provider) || 'claude',
      options: permissionOptions(payload.permission_suggestions),
      title: permissionTitle(tool), subject: describeTool(tool, payload.tool_input),
      createdAt: createdAt || Date.now(), expiresAt,
    });
    this._changed();
  }

  removeQuestion(id) {
    if (this.questions.delete(id)) this._changed();
  }

  setHostLabel(pid, info) {
    this.hostLabels.set(pid, info);
    this._changed();
  }

  // Итоговый список сессий для UI.
  sessions() {
    const out = [];
    const seen = new Set();
    for (const f of this.files) {
      const h = f.sessionId ? this.hook.get(f.sessionId) : null;
      if (f.sessionId) seen.add(f.sessionId);
      out.push(this._row(f.sessionId, f, h));
    }
    for (const [sid, h] of this.hook) {
      if (seen.has(sid) || h.ended) continue;
      out.push(this._row(sid, null, h));
    }
    return out;
  }

  _row(sid, f, h) {
    const cwd = (f && f.cwd) || (h && h.cwd) || '';
    const qs = [...this.questions.values()].filter((q) => sid && q.sessionId === sid);
    // Файл сессии может отставать (Desktop): если хуки свежее файла — верим хукам.
    const hookFresh = !!h && h.busy && Date.now() - h.lastEventAt < HOOK_BUSY_TTL_MS;
    const busy = f ? f.status === 'busy' || (hookFresh && (f.status !== 'idle' || h.lastEventAt > (f.statusUpdatedAt || 0))) : !!(h && h.busy);
    let state = busy ? 'working' : 'idle';
    const done = sid ? this.done.get(sid) : null;
    const seen = sid ? this.seenDone.get(sid) : null;
    if (state === 'idle' && done) state = 'done';
    if (qs.length) state = 'question';
    const host = f ? this.hostLabels.get(f.pid) : null;
    const tool = h && h.tool && busy ? h.tool : null;
    return {
      id: sid || `pid:${f.pid}`,
      sessionId: sid,
      pid: f ? f.pid : null,
      name: (f && f.name) || path.basename(cwd) || ((h && h.provider === 'codex') ? 'Codex' : 'Claude Code'),
      cwd,
      entrypoint: f ? f.entrypoint : '',
      host: host || (f && f.entrypoint === 'claude-desktop' ? { label: null, kind: 'desktop' } : { label: null, kind: 'terminal' }),
      state,
      hooked: !!h,
      provider: (h && h.provider) || 'claude',
      tool: tool ? { name: displayTool(tool.name), detail: tool.detail, startedAt: tool.startedAt } : null,
      waitingFor: qs.length ? (qs[0].kind === 'permission' ? 'permission' : 'answer') : null,
      waitingTool: qs.length ? displayTool(qs[0].tool) : null,
      since: (f && f.statusUpdatedAt) || (h && h.lastEventAt) || Date.now(),
      doneAt: state === 'done' ? done.at : seen && state === 'idle' ? seen.at : null,
      ...promptFields('lastPrompt', state === 'done' ? done.prompt : seen && state === 'idle' ? seen.prompt : null),
      recentDone: !!seen && state === 'idle', // просмотренное «готово»: первой строкой до сворачивания
      // Подробности (AC-12)
      startedAt: (f && f.startedAt) || (h && h.startedAt) || null,
      ...promptFields('prompt', sid ? this.lastPrompt.get(sid) : null),
      actions: sid ? this.recentActions(sid) : [],
      reply: sid && !busy && this.replies.has(sid) ? this.replies.get(sid).text : '',
      replyAt: sid && !busy && this.replies.has(sid) ? this.replies.get(sid).at : null,
    };
  }

  snapshot() {
    const sessions = this.sessions();
    const byId = new Map(sessions.map((s) => [s.sessionId, s]));
    const label = (sid) => { const s = byId.get(sid); return s ? s.name : (sid ? sid.slice(0, 8) : ''); };
    const questions = [...this.questions.values()]
      .sort((a, b) => (a.kind === 'permission' ? 0 : 1) - (b.kind === 'permission' ? 0 : 1) || a.createdAt - b.createdAt)
      .map((q) => ({ ...q, provider: q.provider || (byId.get(q.sessionId) || {}).provider || 'claude', tool: displayTool(q.tool), sessionName: label(q.sessionId), sessionCwd: (byId.get(q.sessionId) || {}).cwd || '' }));
    const agents = [...this.agents.values()]
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((a) => ({ ...a, sessionName: label(a.sessionId) }));
    return { sessions, questions, agents };
  }
}

// DEV-22: варианты «Да, и больше не спрашивать» — только из permission_suggestions, которые прислал
// сам Claude Code (docs: PermissionRequest). Ничего не выдумываем. Возвращает [{ index, kind, rule, dest }],
// index — позиция в исходном массиве (по ней main берёт исходный объект и возвращает его как есть).
const DESTS = new Set(['session', 'localSettings', 'projectSettings', 'userSettings']);
const ruleText = (r) => (r && typeof r.toolName === 'string' ? (typeof r.ruleContent === 'string' && r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName) : null);
function permissionOptions(suggestions) {
  if (!Array.isArray(suggestions)) return [];
  const out = [];
  suggestions.forEach((s, index) => {
    if (!s || typeof s !== 'object' || !DESTS.has(s.destination)) return;
    if (s.type === 'addRules' && s.behavior === 'allow' && Array.isArray(s.rules) && s.rules.length) {
      const rules = s.rules.map(ruleText);
      if (rules.some((x) => !x)) return;
      out.push({ index, kind: 'always', rule: rules.join(', '), dest: s.destination });
    } else if (s.type === 'setMode' && s.mode === 'acceptEdits') {
      out.push({ index, kind: 'edits', rule: null, dest: s.destination });
    }
  });
  return out.slice(0, 3);
}

// { text, from } → { [key]: текст, [key + 'From']: имя сессии-отправителя или null }
function promptFields(key, p) {
  return { [key]: (p && p.text) || '', [key + 'From']: (p && p.from) || null };
}

module.exports = {
  permissionOptions, cleanPrompt, skipAssignments, ACTIONS_KEPT, ACTIONS_SHOWN, WidgetState, describeTool, permissionTitle, displayTool };
