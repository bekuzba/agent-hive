'use strict';
/* global widget, cwI18n, renderTeam, initTeam */
// Renderer: рисует иконку и панель по состоянию из main-процесса.
// Разметка и классы — из design/mockup.html, поведение — design/SPEC.md, строки — design/i18n.
//
// Важно: секундные таймеры («12с», «0:42», «1:38», полоса таймаута) обновляют только
// textContent/style элементов с data-атрибутами (tickTimes) и не меняют HTML-строку
// секций. Иначе раз в секунду кнопки пересоздавались бы и клик, попавший между
// mousedown и mouseup, терялся.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let S = null; // состояние из main
const ROLE = location.hash === '#panel' ? 'panel' : 'orb'; // какое из двух окон (AC-13)
let L = cwI18n.create(window.I18N, 'en');
const t = (k, p) => L.t(k, p);

const ui = {
  expanded: false,
  tab: 'status',
  agentsOpen: false,
  repliesOpened: new Map(),   // id сессии -> replyAt уже раскрытого ответа
  openSession: null,       // id раскрытой карточки сессии (AC-12), одна за раз
  justOpened: null,
  showAllQuestions: false,
  expandedSubjects: new Set(),
  ghosts: new Map(),       // id -> { q, kind: 'sent'|'expired', result, until }
  responded: new Map(),    // id -> 'allow'|'deny'|'term'
  respondedOpt: new Map(), // id -> выбранный вариант «Да, и больше не спрашивать» (DEV-22)
  allowMenu: null,         // id карточки с открытым меню «Да ▾»
  errors: new Map(),       // id -> текст ошибки ответа
  prevQuestions: new Map(),
  dir: null,
  terminal: null,
  menuOpen: false,
  menuIndex: 0,
  launching: false,
  launchError: null,       // { code } | { text }
  installing: false,       // терминал с установщиком Claude Code открыт, ждём появления claude
  installError: null,
  hooksBusy: false,
  usageBusy: false,
  hooksError: null,
};

// ---------- язык ----------

function applyLanguage() {
  const lang = cwI18n.resolveLang(S.prefs.language, [...(S.systemLocales || []), S.systemLocale]);
  if (L.lang === lang && applyLanguage.done) return;
  applyLanguage.done = true;
  L = cwI18n.create(window.I18N, lang);
  document.documentElement.lang = L.htmlLang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      el.setAttribute(attr, t(key));
    }
  }
  // Сбросить кэш HTML, чтобы секции перерисовались на новом языке.
  for (const el of document.querySelectorAll('*')) if (el.__html) el.__html = null;
}

// ---------- форматирование ----------

function shortPath(p) {
  if (!p) return '';
  const home = S && S.home;
  let s = p;
  const win = S && S.platform === 'win32';
  if (home && (win ? s.toLowerCase().startsWith(home.toLowerCase()) : s.startsWith(home))) s = '~' + s.slice(home.length);
  const sep = win ? /[\\/]/ : /\//;
  const parts = s.split(sep).filter((x, i) => x !== '' || i === 0);
  if (parts.length > 4) {
    const j = win ? '\\' : '/';
    return [parts[0], '…', parts[parts.length - 2], parts[parts.length - 1]].join(j);
  }
  return s;
}

function baseName(p) {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p || '';
}

function ago(ts) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return t('time.seconds', { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('time.minutes', { n: m });
  const h = Math.floor(m / 60);
  return m % 60 ? t('time.hoursMinutes', { h, m: m % 60 }) : t('time.hours', { n: h });
}

function mss(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const icon = (id, cls = 'icon') => `<svg class="${cls}"><use href="#${id}"/></svg>`;

function setHTML(el, html) {
  if (el.__html !== html) { el.innerHTML = html; el.__html = html; }
  tickTimes(el);
}

// Обновить все «живые» времена внутри el (или во всём документе).
function tickTimes(root = document) {
  const now = Date.now();
  for (const el of root.querySelectorAll('[data-ago]')) el.textContent = ago(Number(el.dataset.ago));
  for (const el of root.querySelectorAll('[data-ago-suffix]')) {
    const v = t('sd.ago', { time: ago(Number(el.dataset.agoSuffix)) });
    el.textContent = v;
    const row = el.closest('.act-row');
    if (row) row.title = row.dataset.title + ' · ' + v; // в компактной панели время только в title
  }
  for (const el of root.querySelectorAll('[data-mss]')) el.textContent = mss(now - Number(el.dataset.mss));
  for (const el of root.querySelectorAll('[data-left]')) el.textContent = mss(Math.ceil((Number(el.dataset.left) - now) / 1000) * 1000);
  for (const el of root.querySelectorAll('[data-expires]')) {
    const total = Number(el.dataset.expires) - Number(el.dataset.created);
    const p = Math.max(0, Math.min(1, (Number(el.dataset.expires) - now) / total));
    el.style.setProperty('--progress', p.toFixed(3));
  }
}

// Ошибки из main приходят с кодом в квадратных скобках.
function errText(e) {
  const msg = String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  let m;
  if (/^\[folder\]/.test(msg)) return t('term.errorFolder');
  if ((m = /^\[terminal:([^\]]+)\]/.exec(msg))) return t('term.errorTerminal', { terminal: m[1] });
  if (/^\[noTerminal\]/.test(msg)) return t('term.noTerminal');
  if ((m = /^\[badjson:([^\]]*)\]/.exec(msg))) return t('hooks.errorRead', { line: m[1] });
  if (/^\[wayland\]/.test(msg)) return t('linux.errWayland');
  if (/^\[tools\]/.test(msg)) return t('linux.errTools');
  if (/^\[session\]/.test(msg)) return t('q.sessionEnded');
  return msg;
}

// ---------- общее состояние ----------

function overall() {
  if (!S) return { state: 'idle', working: 0, waiting: 0, idle: 0, done: 0, questions: 0 };
  const count = (st) => S.sessions.filter((s) => s.state === st).length;
  const working = count('working');
  const done = count('done');
  const questions = S.questions.length;
  const state = questions ? 'question' : working ? 'working' : done ? 'done' : 'idle';
  const longWait = !questions && working > 0 &&
    S.sessions.filter((s) => s.state === 'working').every((s) => s.since && Date.now() - s.since > LONG_WAIT_MS);
  return { state, longWait, working, waiting: count('question'), idle: count('idle'), done, questions };
}

const STATES = ['is-idle', 'is-working', 'is-question', 'is-done', 'is-wait', 'is-error'];
const YAWN_AFTER_MS = 10 * 60 * 1000; // простой дольше 10 минут: маскот зевает
let idleSince = Date.now();
const LONG_WAIT_MS = 5 * 60 * 1000; // «долго ждём»: все работающие сессии без новостей дольше 5 минут
function setStateClass(el, st) {
  el.classList.remove(...STATES);
  el.classList.add(`is-${st}`);
}

function renderOrb() {
  const o = overall();
  const orb = $('orb');
  setStateClass(orb, o.longWait ? 'wait' : o.state);
  if (o.state !== 'idle' || o.longWait) idleSince = Date.now();
  orb.classList.toggle('is-yawn', o.state === 'idle' && Date.now() - idleSince >= YAWN_AFTER_MS);
  orb.classList.toggle('orb--s', S.prefs.iconSize === 's');
  orb.classList.toggle('orb--l', S.prefs.iconSize === 'l');
  const badge = $('orb-badge');
  // «Готово» — отдельная метка внизу слева (.has-done), кольцо — по приоритету (SPEC §11.1).
  orb.classList.toggle('has-done', o.done > 0);
  const count = o.state === 'question' ? '?' : o.working > 9 ? '9+' : o.working ? String(o.working) : '';
  setHTML(badge, o.longWait ? '' : esc(count));
  orb.classList.toggle('has-count', !!count);
  const label = o.state === 'question' ? t('orb.question')
    : o.state === 'working' ? t('orb.working', { count: o.working })
    : o.state === 'done' ? t('orb.done', { count: o.done })
    : t('orb.idle');
  orb.classList.toggle('is-muted', !!S.prefs.dnd);
  let full = o.done > 0 && o.state !== 'done' ? t('orb.hasDone', { label, count: o.done }) : label;
  if (S.prefs.dnd) full = `${full}. ${t('orb.muted')}`;
  orb.setAttribute('aria-label', full);
  orb.title = full;
}

function renderNav() {
  const o = overall();
  const st = $('tab-status');
  setStateClass(st, o.state);
  for (const tb of ['status', 'terminal', 'team', 'settings']) $(`tab-${tb}`).setAttribute('aria-selected', String(ui.tab === tb));
  const gear = $('tab-settings'), gearOn = ui.tab === 'settings';
  gear.setAttribute('aria-pressed', String(gearOn));
  const gearLabel = t(gearOn ? 'tab.settingsClose' : 'tab.settings');
  gear.title = gearLabel; gear.setAttribute('aria-label', gearLabel);
  let title;
  if (ui.tab === 'terminal') title = `<b>${esc(t('title.newSession'))}</b>`;
  else if (ui.tab === 'team') title = `<b>${esc(t('team.title'))}</b>`;
  else if (ui.tab === 'settings') title = `<b>${esc(t('tab.settings'))}</b>`;
  else if (!S.sessions.length && !o.questions) title = esc(t('summary.none'));
  else {
    // Первая (главная) часть — жирным, максимум две части.
    const parts = [];
    if (o.questions) parts.push(t('summary.question', { count: o.questions }));
    if (o.done) parts.push(t('summary.done', { count: o.done }));
    if (o.working) parts.push(t('summary.working', { count: o.working }));
    if (o.idle) parts.push(t('summary.idle', { count: o.idle }));
    const [first, second] = parts;
    title = `<b>${esc(first)}</b>${second ? ` · ${esc(second)}` : ''}`;
  }
  setHTML($('nav-title'), title);
  for (const v of ['status', 'terminal', 'team', 'settings']) $(`view-${v}`).hidden = ui.tab !== v;
  const pin = $('pin');
  const pinned = !!S.prefs.pinned;
  pin.setAttribute('aria-pressed', String(pinned));
  pin.setAttribute('aria-label', t(pinned ? 'nav.unpin' : 'nav.pin'));
  pin.title = t(pinned ? 'nav.pinnedHint' : 'nav.pinHint');
  const panel = $('panel');
  panel.classList.toggle('panel--compact', S.prefs.panelSize === 'compact');
  panel.classList.toggle('panel--large', S.prefs.panelSize === 'large');
}

// ---------- вкладка «Статус» ----------

function hostChip(s) {
  const kind = s.host.kind;
  const id = kind === 'desktop' ? 'i-desktop' : kind === 'vscode' || kind === 'ide' ? 'i-code' : 'i-terminal';
  const label = s.host.label || (kind === 'desktop' ? t('env.desktop') : t('env.terminal'));
  return `<span class="chip">${icon(id, 'icon icon--xs')}${esc(label)}</span>`;
}

// Запрос; если пришёл от другой сессии Claude Code — «Сообщение от {from}: текст».
function promptText(text, from) {
  return from ? t('sd.fromSession', { from, text }) : text;
}

const sep = '<span class="sep">·</span>';
const timeSpan = (ts) => `<span class="session-row__time" data-ago="${ts}"></span>`;

function sessionActivity(s) {
  if (s.state === 'question') {
    const what = s.waitingFor === 'permission' ? t('session.waitingPermission') : t('session.waitingAnswer');
    return `<span>${esc(what)}</span>${s.waitingTool ? `${sep}<span class="code session-row__arg">${esc(s.waitingTool)}</span>` : ''}`;
  }
  if (s.state === 'working') {
    if (s.tool) {
      return `<span class="code session-row__tool">${esc(s.tool.name)}</span>`
        + (s.tool.detail ? `${sep}<span class="code session-row__arg" title="${esc(s.tool.detail)}">${esc(s.tool.detail)}</span>` : '')
        + sep + timeSpan(s.tool.startedAt);
    }
    return `<span>${esc(t('session.working'))}</span>${sep}${timeSpan(s.since)}`;
  }
  if (s.state === 'done' || (s.state === 'idle' && s.recentDone)) {
    return `<span>${esc(t('session.done'))}</span>`
      + (s.lastPrompt ? `${sep}<span class="session-row__arg session-row__prompt" title="${esc(promptText(s.lastPrompt, s.lastPromptFrom))}">${esc(promptText(s.lastPrompt, s.lastPromptFrom))}</span>` : '')
      + sep + timeSpan(s.doneAt);
  }
  return `<span>${esc(t('session.idle'))}</span>${sep}${timeSpan(s.since)}`;
}

// ----- подробности сессии (AC-12, SPEC §11.6) -----

const ACT_ICONS = {
  Bash: 'i-terminal', Edit: 'i-edit', MultiEdit: 'i-edit', Write: 'i-edit', NotebookEdit: 'i-edit',
  Read: 'i-file', Grep: 'i-search', Glob: 'i-search', WebFetch: 'i-globe', WebSearch: 'i-globe',
  Task: 'i-agents', Agent: 'i-agents',
};

// Аргумент действия: путь — от корня проекта, URL — без схемы.
function actArg(detail, cwd) {
  let d = String(detail || '');
  const root = String(cwd || '').replace(/[\\/]+$/, '');
  if (root && (d.startsWith(root + '/') || d.startsWith(root + '\\'))) d = d.slice(root.length + 1);
  return d.replace(/^https?:\/\//, '');
}

function sessionDetails(s) {
  const uptime = s.startedAt
    ? `<span class="sd-meta__uptime">${esc(t('sd.startedAgo', { time: '\u0000' })).replace('\u0000', `<span data-ago="${s.startedAt}"></span>`)}</span>`
    : '';
  const meta = `<div class="sd-meta"><span class="sd-meta__path">${esc(s.cwd)}</span>${uptime}</div>`;
  const openBtn = `<div class="sd-actions"><button class="btn btn--secondary btn--sm" data-act="focus-session" data-sid="${esc(s.sessionId || '')}">${icon('i-open', 'icon icon--sm')}${esc(t('sd.openWindow'))}</button></div>`;
  if (!s.hooked) {
    return meta
      + `<div class="sd-nohooks">${icon('i-plug', 'icon icon--sm')}<span>${esc(t('sd.noHooks'))}</span><button class="btn btn--ghost btn--sm" data-act="install-hooks" ${ui.hooksBusy ? 'disabled' : ''}>${esc(t('hooks.connect'))}</button></div>`
      + openBtn;
  }
  let html = meta;
  if (s.reply) {
    html += `<div class="sd-block"><div class="sd-label">${esc(t('sd.reply'))}</div><div class="sd-reply" tabindex="0">${esc(s.reply)}</div></div>`;
  }
  if (s.prompt) {
    html += `<div class="sd-block"><div class="sd-label">${esc(t('sd.lastPrompt'))}</div><div class="sd-prompt" title="${esc(promptText(s.prompt, s.promptFrom))}">${esc(promptText(s.prompt, s.promptFrom))}</div></div>`;
  }
  if (s.tool) {
    const arg = s.tool.detail ? `<span class="code" title="${esc(s.tool.detail)}">${esc(actArg(s.tool.detail, s.cwd))}</span>` : '';
    html += `<div class="sd-block"><div class="sd-label">${esc(t('sd.now'))}</div><div class="sd-now"><span class="chip chip--tool">${esc(s.tool.name)}</span>${arg}<span class="session-row__time" data-ago="${s.tool.startedAt}"></span></div></div>`;
  }
  const acts = (s.actions || []).map((x) => {
    const arg = actArg(x.detail, s.cwd);
    let status;
    if (x.ok == null) status = '<span class="spinner act-row__status"></span>';
    else if (x.ok) status = `<svg class="icon act-row__status act-row__status--ok" aria-label="${esc(t('sd.ok'))}"><use href="#i-check"/></svg>`;
    else status = `<svg class="icon act-row__status act-row__status--fail" aria-label="${esc(t('sd.failed'))}"><use href="#i-x"/></svg>`;
    const title = `${x.tool}${arg ? ` · ${arg}` : ''}`;
    return `<li class="act-row" data-title="${esc(title)}">${icon(ACT_ICONS[x.tool] || 'i-code', 'icon act-row__icon')}<span class="act-row__arg"><b>${esc(x.tool)}</b>${esc(arg)}</span><span class="act-row__ago" data-ago-suffix="${x.startedAt}"></span>${status}</li>`;
  }).join('');
  html += `<div class="sd-block"><div class="sd-label">${esc(t('sd.recent'))}</div>${acts ? `<ul class="act-list">${acts}</ul>` : `<div class="sd-meta__uptime">${esc(t('sd.noActions'))}</div>`}</div>`;
  const agents = S.agents.filter((x) => x.sessionId === s.sessionId);
  if (agents.length) {
    html += `<div class="sd-block"><div class="sd-label">${esc(t('sd.agents'))} <span class="section-label__count">${agents.length}</span></div>`
      + agents.map((x) => `<div class="sd-agent"><span class="chip">${esc(x.type)}</span><span class="sd-agent__desc" title="${esc(x.description)}">${esc(x.description)}</span><span class="session-row__time" data-mss="${x.startedAt}"></span></div>`).join('')
      + '</div>';
  }
  return html + openBtn;
}

// Помощники (субагенты) этой сессии, новые первыми.
const HELPERS_SHOWN = 3;
function sessionHelpers(s) {
  return s.sessionId ? S.agents.filter((x) => x.sessionId === s.sessionId).sort((a, b) => b.startedAt - a.startedAt) : [];
}
function helpersChip(list) {
  if (!list.length) return '';
  return `<span class="chip session-row__helpers" title="${esc(t('sd.helpersCount', { count: list.length }))}">${icon('i-agents', 'icon icon--xs')}${list.length}</span>`;
}
function helpersList(list) {
  if (!list.length) return '';
  const rows = list.slice(0, HELPERS_SHOWN).map((a) => `<li class="session-helper" title="${esc(`${a.type}: ${a.description || ''}`)}"><span class="status-dot is-working"></span><span class="session-helper__desc">${esc(a.description || a.type)}</span><span class="session-helper__time" data-mss="${a.startedAt}"></span></li>`).join('');
  const more = list.length > HELPERS_SHOWN ? `<li class="session-helpers__more">${esc(t('sd.helpersMore', { count: list.length - HELPERS_SHOWN }))}</li>` : '';
  return `<ul class="session-helpers" aria-label="${esc(t('sd.agents'))}">${rows}${more}</ul>`;
}

function agentTag(provider) {
  return provider && provider !== 'claude' ? `<span class="agent-tag agent-tag--${esc(provider)}">${esc(agentName(provider))}</span>` : '';
}
const agentName = (provider) => (provider === 'codex' ? 'Codex' : 'Claude Code');

function codexGroup() {
  const c = S.codex || { status: 'none' };
  const err = ui.codexError || (c.status === 'error' ? errText(c.error) : null);
  const dis = ui.codexBusy ? 'disabled' : '';
  const status = c.status === 'installed'
    ? `<div class="setting-row__status"><span class="status-dot is-working" style="width:6px;height:6px;box-shadow:none;animation:none"></span>${esc(t('hooks.connected'))}</div><div class="setting-row__hint">${esc(t('codex.trustHint'))}</div>`
    : err ? `<div class="setting-row__status setting-row__status--error">${icon('i-alert', 'icon icon--xs')}${esc(err)}</div>`
    : `<div class="setting-row__status setting-row__status--off"><span class="status-dot is-idle" style="width:6px;height:6px"></span>${esc(c.status === 'partial' ? t('hooks.partial') : t('hooks.notConnected'))}</div><div class="setting-row__hint">${esc(t('codex.hint'))}</div>`;
  const btn = c.status === 'installed'
    ? `<button class="btn btn--secondary btn--sm" data-act="uninstall-codex" ${dis}>${esc(t('hooks.disconnect'))}</button>`
    : `<button class="btn btn--${err ? 'secondary' : 'primary'} btn--sm" data-act="install-codex" ${dis}>${esc(t(err ? 'hooks.retry' : 'hooks.connect'))}</button>`;
  return `<div class="section-label">Codex CLI</div>
    <div class="settings-group"><div class="setting-row"><div class="setting-row__text"><div class="setting-row__label">${esc(t('codex.hooks'))}</div>${status}</div>${btn}</div></div>`;
}

function sessionRow(s) {
  const helpers = sessionHelpers(s);
  const mark = s.state === 'done' ? icon('i-check', 'icon done-mark') : `<span class="status-dot is-${s.state}"></span>`;
  const open = ui.openSession === s.id;
  const did = `sd-${String(s.id).replace(/[^\w-]/g, '_')}`;
  return `<li class="session-item${open ? ' session-item--open' : ''}" data-item="${esc(s.id)}"><button class="session-row is-${s.state}" data-row="${esc(s.id)}" aria-expanded="${open}" aria-controls="${did}" title="${esc(t(open ? 'sd.collapse' : 'sd.expand'))}">
    ${mark}
    <span class="session-row__top">
      <span class="session-row__name" title="${esc(s.name)}">${esc(s.name)}</span>
      <span class="session-row__path" title="${esc(s.cwd)}">${esc(shortPath(s.cwd))}</span>
    </span>
    <span class="session-row__activity">${sessionActivity(s)}</span>
    <span class="session-row__side">${agentTag(s.provider)}${helpersChip(helpers)}${hostChip(s)}${icon('i-chevron-down', 'icon session-row__chev')}</span>
  </button>
  ${helpersList(helpers)}
  <div class="session-details" id="${did}" role="region" aria-label="${esc(s.name)}"><div class="session-details__inner">${open ? sessionDetails(s) : ''}</div></div></li>`;
}

function questionTitle(q) {
  return t(q.title, { tool: q.tool });
}

function openTerminalLabel() {
  return t('q.openTerminalShort');   // длинная подпись «Ответить в терминале» не помещается рядом с «Нет / Да»
}

// DEV-22: «Да ▾» только если Claude Code прислал варианты (permission_suggestions); иначе — обычная кнопка.
const DEST_FILE = { localSettings: '.claude/settings.local.json', projectSettings: '.claude/settings.json', userSettings: '~/.claude/settings.json' };
function shortPath(p) { const h = S && S.home; return h && p && p.startsWith(h) ? `~${p.slice(h.length)}` : (p || ''); }
const hkHint = (a) => cwHotkeys.hint(a, S.platform);

function yesButton(q) {
  const yes = `<button class="btn btn--primary" data-act="allow" title="${esc(hkHint('allow'))}">${esc(t('q.yes'))}<span class="kbd">${esc(hkHint('allow'))}</span></button>`;
  if (!(q.options || []).length) return yes;
  return `<span class="split-btn">${yes}<button class="btn btn--primary" data-act="allow-menu" aria-haspopup="menu" aria-expanded="${ui.allowMenu === q.id}" aria-label="${esc(t('q.moreOptions'))}" title="${esc(t('q.moreOptions'))}">${icon('i-chevron-down', 'icon icon--xs')}</button></span>`;
}
function allowMenu(q) {
  const item = (attrs, main, hint) => `<li><button class="pop-menu__item" role="menuitem" ${attrs}><span class="pop-menu__text">${esc(main)}${hint ? `<span class="pop-menu__hint">${hint}</span>` : ''}</span></button></li>`;
  const always = q.options.filter((o) => o.kind === 'always');
  const edits = q.options.filter((o) => o.kind === 'edits');
  const rows = [item('data-act="allow"', t('q.yesOnce'))];
  for (const o of always) {
    const where = o.dest === 'session' ? '' : (o.dest === 'userSettings' ? DEST_FILE.userSettings : shortPath(q.sessionCwd) || DEST_FILE[o.dest]);
    const hint = where && o.dest !== 'session' ? t('q.yesAlwaysHint', { rule: `\u0001${o.rule}\u0002`, path: where }) : `\u0001${o.rule}\u0002`;
    rows.push(item(`data-act="allow-opt" data-opt="${q.options.indexOf(o)}"`, o.dest === 'session' ? t('q.yesSession') : t('q.yesAlways'), esc(hint).replace('\u0001', '<span class="code">').replace('\u0002', '</span>')));
  }
  if (edits.length) {
    rows.push('<li class="pop-menu__sep" role="separator"></li>');
    for (const o of edits) rows.push(item(`data-act="allow-opt" data-opt="${q.options.indexOf(o)}"`, t('q.acceptEdits'), esc(t('q.acceptEditsHint'))));
  }
  return `<ul class="pop-menu pop-menu--static" role="menu">${rows.join('')}</ul>`;
}

function questionCard(q) {
  const answering = S.prefs.answerPermissions;
  const src = `<span class="q-card__source" title="${esc(q.sessionName)} · ${esc(q.sessionCwd)}">${q.provider && q.provider !== 'claude' ? `${esc(agentName(q.provider))} · ` : ''}${esc(q.sessionName)}</span>`;
  const subjCls = `q-card__subject${ui.expandedSubjects.has(q.id) ? ' q-card__subject--expanded' : ''}`;
  const subject = q.subject || (q.kind === 'notification' ? '' : '');
  const err = ui.errors.get(q.id);
  const errHtml = err ? `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(err)}</span></div>` : '';
  const openBtn = (cls) => `<button class="btn ${cls} btn--sm" data-act="terminal" title="${esc(t('q.openTerminalHint'))} (${esc(hkHint('terminal'))})"${cls === 'btn--secondary' ? ' style="margin-left:auto"' : ''}>${icon('i-open', 'icon icon--sm')}${esc(openTerminalLabel())}<span class="kbd">${esc(hkHint('terminal'))}</span></button>`;
  if (q.kind === 'permission' && answering) {
    return `<article class="q-card q-card--permission${err ? ' q-card--error' : ''}" data-q="${esc(q.id)}" data-created="${q.createdAt}" data-expires="${q.expiresAt}">
      <header class="q-card__head">
        <span class="chip chip--tool">${esc(q.tool)}</span>
        <span class="q-card__title">${esc(questionTitle(q))}</span>
        ${src}
      </header>
      ${S.prefs.panelSize === 'compact' ? '' : `<div class="q-card__why">${esc(t(String(q.title).replace(/^q\./, 'q.why.'), { tool: q.tool }))}</div>`}
      ${subject ? `<div class="${subjCls}" data-subject="${esc(q.id)}" title="${esc(subject)}">${esc(subject)}</div>` : ''}
      ${errHtml}
      <div class="q-card__actions">
        ${openBtn('btn--ghost')}
        <span class="q-card__timeleft" title="${esc(t('q.timeLeftHint'))}" data-left="${q.expiresAt}"></span>
        <button class="btn btn--danger" data-act="deny" title="${esc(hkHint('deny'))}">${esc(t('q.no'))}<span class="kbd">${esc(hkHint('deny'))}</span></button>
        ${yesButton(q)}
      </div>
      ${ui.allowMenu === q.id && (q.options || []).length ? allowMenu(q) : ''}
      <div class="q-card__timer" aria-hidden="true"></div>
    </article>`;
  }
  const head = q.kind === 'permission'
    ? `<span class="chip chip--tool">${esc(q.tool)}</span>`
    : '<svg class="icon" style="color:var(--c-question)"><use href="#i-question"/></svg>';
  const shown = subject || (q.kind === 'notification' ? t('q.waiting') : '');
  return `<article class="q-card q-card--waiting" data-q="${esc(q.id)}">
    <header class="q-card__head">${head}<span class="q-card__title">${esc(questionTitle(q))}</span>${src}</header>
    ${shown ? `<div class="${subjCls}" data-subject="${esc(q.id)}" title="${esc(shown)}">${esc(shown)}</div>` : ''}
    ${errHtml}
    <div class="q-card__actions">${openBtn('btn--secondary')}</div>
  </article>`;
}

// Итог выбора «Да, и больше не спрашивать»: какое правило и куда записано (SPEC §12.1).
function ghostDesc(g) {
  const o = g.opt;
  if (!o) return '';
  let text;
  if (o.kind === 'always') text = t('q.ruleAdded', { rule: o.rule, file: o.dest === 'session' ? t('q.acceptEditsHint') : (DEST_FILE[o.dest] || o.dest) });
  else text = `${t('q.acceptEdits')}: ${t('q.acceptEditsHint')}`;
  return `<div class="q-card__desc">${esc(text)}</div>`;
}

function ghostCard(id, g) {
  if (g.kind === 'expired') {
    return `<article class="q-card q-card--expired" data-ghost="${esc(id)}">
      <header class="q-card__head"><span class="chip chip--tool">${esc(g.q.tool)}</span><span class="q-card__title">${esc(t('q.expired'))}</span><span class="q-card__source">${esc(g.q.sessionName)}</span></header>
      <div class="q-card__desc">${esc(t('q.expiredHint'))}</div>
      <div class="q-card__actions"><button class="btn btn--secondary btn--sm" style="margin-left:auto" data-ghost-act="terminal" data-session="${esc(g.q.sessionId)}">${icon('i-open', 'icon icon--sm')}${esc(openTerminalLabel())}</button></div>
    </article>`;
  }
  const res = g.result === 'allow' ? ['allow', 'i-check', t(g.opt && g.opt.kind === 'always' ? 'q.allowedAlways' : 'q.allowed')]
    : g.result === 'deny' ? ['deny', 'i-x', t('q.denied')] : ['term', 'i-open', t('q.passedToTerminal')];
  return `<article class="q-card q-card--sent${g.leaving ? ' q-card--leaving' : ''}" data-ghost="${esc(id)}">
    <header class="q-card__head">
      <span class="chip chip--tool">${esc(g.q.tool)}</span>
      <span class="q-card__title truncate">${esc(g.q.subject || questionTitle(g.q))}</span>
      <span class="q-card__result q-card__result--${res[0]}">${icon(res[1], 'icon icon--sm')}${esc(res[2])}</span>
    </header>${ghostDesc(g)}
  </article>`;
}

function hooksErrorText() {
  return ui.hooksError || (S.hooks.status === 'error' ? errText(S.hooks.error) : null);
}

// Первый запуск (D-18, SPEC §14.3; UX-ревью): мастер из трёх шагов вместо списка.
// Шаги: 1 Claude Code установлен, 2 Hive соединён с Claude Code, 3 связь работает (появилась сессия).
// Закрыть можно в любой момент («Пропустить»); если соединения нет, остаётся плашка hooks-banner.
function welcomeSteps() {
  const missing = !!(S.claude && S.claude.installed === false);
  const hooked = S.hooks.status === 'installed';
  const verified = hooked && S.sessions.length > 0;
  return [
    { id: 'claude', done: !missing },
    { id: 'hooks', done: hooked },
    { id: 'verify', done: verified },
  ];
}

function welcomeCard() {
  const compact = S.prefs.panelSize === 'compact';
  const steps = welcomeSteps();
  const doneCount = steps.filter((x) => x.done).length;
  const cur = steps.findIndex((x) => !x.done);   // -1: всё готово
  const all = cur === -1;
  const num = (i) => (steps[i].done ? icon('i-check', 'icon icon--xs') : String(i + 1));
  const li = (i, title, text, extra = '') => `<li class="ux-step${steps[i].done ? ' is-done' : i === cur ? ' is-now' : ''}"><span class="ux-step__n">${num(i)}</span><div><div class="welcome__item-title">${esc(title)}</div><div class="welcome__item-text">${esc(text)}</div>${extra}</div></li>`;
  const term = currentTerminal();
  const step1 = steps[0].done
    ? li(0, t('welcome.step1Title'), t('welcome.step1Text'))
    : li(0, t('welcome.step1MissingTitle'), t('welcome.step1MissingText'),
      `${ui.installError ? `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(ui.installError)}</span></div>` : ''}
       <button class="btn btn--primary btn--sm" data-act="install-claude" ${ui.installing || !term ? 'disabled' : ''}>${esc(t('claude.install'))}</button>
       <button class="btn btn--ghost btn--sm" data-act="recheck-claude">${esc(t('claude.recheck'))}</button>
       ${ui.installing ? `<div class="welcome__item-text">${esc(t('claude.installHint'))}</div>` : ''}`);
  const step2 = steps[1].done
    ? li(1, t('welcome.hooksDoneTitle'), t('welcome.hooksDoneText'))
    : li(1, t('welcome.hooksTitle'), t('welcome.hooksText'),
      `<button class="btn btn--primary btn--sm" data-act="install-hooks" ${ui.hooksBusy ? 'disabled' : ''}>${esc(t('welcome.hooksConnect'))}</button>
       <details class="ux-more"><summary>${esc(t('welcome.moreLink'))}</summary><div class="welcome__item-text">${esc(t('welcome.moreText'))}</div></details>`);
  const step3 = steps[2].done
    ? li(2, t('welcome.step3DoneTitle'), t('welcome.step3DoneText'))
    : li(2, t('welcome.step3Title'), t('welcome.step3Text'));
  const title = all ? t('welcome.allDoneTitle') : t('welcome.title');
  return `<section class="welcome" aria-label="${esc(t('welcome.title'))}">
    <div class="welcome__head"><span class="welcome__logo"><svg><use href="#logo"/></svg></span>
      <div><div class="welcome__title">${esc(title)}</div>${compact ? '' : `<div class="welcome__sub">${esc(t('welcome.sub'))}</div>`}</div></div>
    <div class="ux-prog" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${doneCount}" aria-label="${esc(t('welcome.progress', { done: doneCount, total: steps.length }))}"><i style="width:${Math.round(doneCount / steps.length * 100)}%"></i></div>
    <ol class="ux-steps">${step1}${step2}${step3}</ol>
    <div class="welcome__foot">${compact ? '<span></span>' : `<span class="welcome__once">${esc(t('welcome.progress', { done: doneCount, total: steps.length }))}</span>`}<button class="btn ${all ? 'btn--primary' : 'btn--ghost'} btn--sm" data-act="welcome-ok">${esc(all ? t('welcome.gotIt') : t('welcome.skip'))}</button></div>
  </section>`;
}

// Плашка обновления (0.3.0): ready — скачано, перезапуск ставит (Win, AppImage); available — только уведомление (mac, .deb)
function updateBanner() {
  const u = S.update;
  if (!u || !u.version || !S.prefs.checkUpdates) return '';
  const x = { version: u.version };
  const dismiss = `<button class="btn btn--ghost btn--sm" data-act="update-dismiss">${esc(t('update.later'))}</button>`;
  if (u.status === 'ready') return `<div class="mute-banner" role="status">${icon('i-arrow-up', 'icon icon--sm')}<span>${esc(t('update.ready', x))}</span><button class="btn btn--secondary btn--sm" data-act="update-install">${esc(t('update.restart'))}</button>${dismiss}</div>`;
  if (u.status === 'available') return `<div class="mute-banner" role="status">${icon('i-arrow-up', 'icon icon--sm')}<span>${esc(t('update.available', x))}</span><button class="btn btn--secondary btn--sm" data-act="update-download">${esc(t('update.download'))}</button>${dismiss}</div>`;
  return '';
}

// Лимит плана: данные идут из statusLine Claude Code (S.usage), только по явному подключению.
function resetIn(ms) {
  const m = Math.max(1, Math.round((ms - Date.now()) / 60000));
  const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60;
  const u = (k) => t('usage.unit' + k);
  return d ? `${d}${u('D')} ${h}${u('H')}` : h ? `${h}${u('H')} ${mm}${u('M')}` : `${mm}${u('M')}`;
}
function usageBlock() {
  const u = S.usage;
  if (!u || u.status === 'error') return '';
  if (u.status !== 'installed') {
    if (S.hooks.status !== 'installed' || (S.prefs && S.prefs.usageHintDismissed)) return '';
    return `<div class="usage"><div class="usage__note">${icon('i-plug', 'icon icon--sm')}<span>${esc(t('usage.promo'))}</span>
      <button class="btn btn--secondary btn--sm" data-act="install-usage" ${ui.usageBusy ? 'disabled' : ''}>${esc(t('usage.connect'))}</button>
      <button class="btn btn--ghost btn--sm" data-act="dismiss-usage-hint">${esc(t('usage.hide'))}</button></div></div>`;
  }
  if (!u.data) return `<div class="usage"><div class="usage__note">${icon('i-plug', 'icon icon--sm')}<span>${esc(t('usage.waiting'))}</span></div></div>`;
  const row = (label, w) => {
    if (!w) return '';
    const pct = Math.round(w.pct);
    const cls = pct >= 90 ? ' usage__row--high' : pct >= 70 ? ' usage__row--warn' : '';
    return `<div class="usage__row${cls}" role="img" aria-label="${esc(label)}: ${pct}%"><span class="usage__label">${esc(label)}</span><span class="usage__bar"><i style="width:${pct}%"></i></span><span class="usage__pct">${pct}%</span><span class="usage__reset">${w.resetsAt ? esc(t('usage.resetsIn', { time: resetIn(w.resetsAt) })) : ''}</span></div>`;
  };
  return `<div class="usage" title="${esc(t('usage.title'))}">${row(t('usage.fiveHour'), u.data.fiveHour)}${row(t('usage.sevenDay'), u.data.sevenDay)}</div>`;
}

function renderStatus() {
  const body = $('status-body');
  let html = '';
  if (!S.prefs.welcomeSeen) html += welcomeCard();
  html += updateBanner();
  if (S.prefs.dnd) html += `<div class="mute-banner" role="status">${icon('i-moon', 'icon icon--sm')}<span>${esc(t('mute.banner'))}</span><button class="btn btn--ghost btn--sm" data-act="dnd-off">${esc(t('mute.off'))}</button></div>`;
  const hooked = S.hooks.status === 'installed';
  const hasHookData = hooked || S.agents.length > 0 || S.sessions.some((x) => x.hooked);
  if (!hooked) {
    const err = hooksErrorText();
    html += `<div class="hooks-banner" role="status">
      ${icon('i-plug', 'icon hooks-banner__icon')}
      <div class="hooks-banner__text"><b>${esc(S.hooks.status === 'partial' ? t('hooks.partialTitle') : t('hooks.notConnectedTitle'))}</b>${esc(t('hooks.notConnectedText'))}
        ${err ? `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(err)}</span></div>` : ''}</div>
      <button class="btn btn--primary btn--sm" data-act="install-hooks" ${ui.hooksBusy ? 'disabled' : ''}>${esc(t('hooks.connect'))}</button>
    </div>`;
  }
  if (S.serverError) html += `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(t('err.server', { reason: String(S.serverError).replace(/^HTTP server failed to start: /, '') }))}</span></div>`;

  // Карточки вопросов: ответившие/истёкшие «призраки» + живые, старые первыми.
  const cards = [];
  for (const [id, g] of ui.ghosts) cards.push(ghostCard(id, g));
  const qs = S.questions.filter((q) => !ui.responded.has(q.id));
  const visible = ui.showAllQuestions ? qs : qs.slice(0, 2);
  for (const q of visible) cards.push(questionCard(q));
  html += cards.join('');
  if (qs.length > visible.length) {
    html += `<button class="q-more" data-act="more">${esc(t('q.more', { count: qs.length - visible.length }))}${icon('i-chevron-down', 'icon icon--sm')}</button>`;
  }

  // Порядок: вопрос → работает → готово (в т.ч. только что просмотренное) → простой.
  const rank = (s) => (s.state === 'question' ? 0 : s.state === 'working' ? 1 : s.state === 'done' || s.recentDone ? 2 : 3);
  const sessions = [...S.sessions].sort((a, b) => rank(a) - rank(b) || (b.doneAt || b.since) - (a.doneAt || a.since));
  html += usageBlock();
  if (sessions.length) {
    html += `<div class="section-label">${esc(t('section.sessions'))} <span class="section-label__count">${sessions.length}</span></div>`;
    html += `<ul class="session-list">${sessions.map(sessionRow).join('')}</ul>`;
  } else if (!qs.length && !ui.ghosts.size) {
    html += `<div class="empty">
      <div class="empty__art">${icon('i-moon', '')}</div>
      <div class="empty__title">${esc(t('empty.title'))}</div>
      <div class="empty__text">${esc(t('empty.text'))}</div>
      ${claudeMissing() ? `<div class="claude-missing"><div class="claude-missing__head">${icon('i-alert', 'icon icon--sm')}<b>${esc(t('welcome.step1MissingTitle'))}</b></div>
        <div class="claude-missing__text">${esc(t('welcome.step1MissingText'))}</div>
        <div class="claude-missing__actions"><button class="btn btn--primary btn--sm" data-act="install-claude" ${ui.installing || !currentTerminal() ? 'disabled' : ''}>${esc(t('claude.install'))}</button><button class="btn btn--ghost btn--sm" data-act="recheck-claude">${esc(t('claude.recheck'))}</button></div>
        ${ui.installing ? `<div class="claude-missing__hint">${esc(t('claude.installHint'))}</div>` : ''}</div>`
      : `<button class="btn btn--primary" data-act="new-session">${icon('i-terminal', 'icon icon--sm')}${esc(t('empty.newSession'))}</button>`}
    </div>`;
  }
  if (ui.openSession && !sessions.some((s) => s.id === ui.openSession)) ui.openSession = null;
  setHTML(body, html);
  if (ui.justOpened) animateOpen(body);

  // Агенты
  const footer = $('agents');
  // Помощники сессий показываются в самих строках; в футере — только те, чья сессия не видна в списке.
  const shown = new Set(S.sessions.map((x) => x.sessionId).filter(Boolean));
  const orphans = S.agents.filter((a) => !shown.has(a.sessionId));
  const n = orphans.length;
  footer.style.display = hasHookData && !n ? 'none' : '';
  if (!n && ui.agentsOpen) ui.agentsOpen = false;
  footer.className = 'agents-footer' + (!hasHookData || !n ? ' agents-footer--empty' : ui.agentsOpen ? ' agents-footer--open' : '');
  let fh;
  if (!hasHookData) fh = `<div class="agents-footer__bar">${icon('i-agents', 'icon icon--sm')}<span>${esc(t('agents.needHooks'))}</span></div>`;
  else if (!n) fh = `<div class="agents-footer__bar">${icon('i-agents', 'icon icon--sm')}<span>${esc(t('agents.label'))} · 0</span></div>`;
  else {
    fh = `<button class="agents-footer__bar" data-act="agents" aria-expanded="${ui.agentsOpen}">
      ${icon('i-agents', 'icon icon--sm')}<span>${esc(t('agents.label'))} · <b>${n}</b></span>
      <span class="agents-footer__live"><span class="status-dot is-working"></span></span>
      ${icon('i-chevron-up', 'icon icon--sm agents-footer__chev')}
    </button>
    <ul class="agents-footer__list">${orphans.map((a) => `<li class="agent-row" title="${esc(a.description)}">
      <span class="agent-row__desc">${esc(a.description || a.type)}</span>
      <span class="agent-row__time" data-mss="${a.startedAt}"></span>
      <span class="agent-row__meta"><span class="chip">${esc(a.type)}</span><span class="truncate">${esc(a.sessionName)}</span></span>
    </li>`).join('')}</ul>`;
  }
  setHTML(footer, fh);
}

// Раскрытие карточки: перезапускаем переход grid-template-rows 0fr → 1fr и подкручиваем в видимую зону.
function animateOpen(body) {
  const item = body.querySelector('[data-item="' + CSS.escape(ui.justOpened) + '"]');
  ui.justOpened = null;
  if (!item) return;
  item.classList.remove('session-item--open');
  void item.offsetHeight;
  item.classList.add('session-item--open');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => item.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }), reduce ? 0 : 200);
}

// Отслеживаем исчезновение вопросов: ответили → «Разрешено/Отклонено», истекли → «Время вышло».
function trackQuestions() {
  const now = Date.now();
  const cur = new Map(S.questions.map((q) => [q.id, q]));
  for (const [id, q] of ui.prevQuestions) {
    if (cur.has(id)) continue;
    const r = ui.responded.get(id);
    if (r) { const opt = ui.respondedOpt.get(id) || null; ui.ghosts.set(id, { q, kind: 'sent', result: r, opt, until: now + (opt ? 4000 : 1200) }); }
    else if (q.kind === 'permission' && q.expiresAt && q.expiresAt <= now + 1500) ui.ghosts.set(id, { q, kind: 'expired', until: now + 10000 });
    ui.responded.delete(id); ui.respondedOpt.delete(id);
    ui.errors.delete(id);
    ui.expandedSubjects.delete(id);
  }
  ui.prevQuestions = cur;
}

function tickGhosts() {
  const now = Date.now();
  let changed = false;
  for (const [id, g] of ui.ghosts) {
    if (g.kind === 'sent' && !g.leaving && now >= g.until) { g.leaving = true; g.until = now + 300; changed = true; } else if (now >= g.until) { ui.ghosts.delete(id); changed = true; }
  }
  return changed;
}

// ---------- вкладка «Терминал» ----------

const GLYPHS = {
  terminal: ['>_', '#4A4A4A'], iterm2: ['$', '#2E7D4F'], warp: ['W', '#6B4BC2'], ghostty: ['G', '#3A5B8C'],
  wt: ['>_', '#2B2B2B'], powershell: ['PS', '#1F4E8C'], cmd: ['C:', '#111'],
};

function currentTerminal() {
  const ids = S.terminals.map((x) => x.id);
  if (ui.terminal && ids.includes(ui.terminal)) return S.terminals.find((x) => x.id === ui.terminal);
  return S.terminals.find((x) => x.id === S.prefs.defaultTerminal) || S.terminals[0] || null;
}

// Команды claude нет (main проверил: installed === false) — вместо запуска предлагаем установку.
function claudeMissing() {
  return !!(S.claude && S.claude.installed === false);
}

function currentDir() {
  return ui.dir || S.recentDirs[0] || null;
}

function renderTerminal() {
  const dirs = [...S.recentDirs];
  if (ui.dir && !dirs.includes(ui.dir)) dirs.unshift(ui.dir);
  const dir = currentDir();
  setHTML($('folders'), dirs.slice(0, 5).map((d) => `<button class="folder-option" role="radio" aria-checked="${d === dir}" data-dir="${esc(d)}" title="${esc(d)}">
      ${icon('i-folder', 'icon folder-option__icon')}
      <span class="folder-option__main"><span class="folder-option__name">${esc(baseName(d))}</span><span class="folder-option__path">${esc(shortPath(d))}</span></span>
      ${icon('i-check', 'icon folder-option__check')}
    </button>`).join('') + `<button class="folder-option folder-option--browse" data-act="browse">
      ${icon('i-folder-plus', 'icon folder-option__icon')}
      <span class="folder-option__main"><span class="folder-option__name">${esc(t('term.chooseFolder'))}</span></span>
    </button>`);

  const term = currentTerminal();
  const missing = claudeMissing();
  const cm = $('claude-missing');
  cm.hidden = !missing;
  if (missing) {
    setHTML(cm, `<div class="claude-missing__head">${icon('i-alert', 'icon icon--sm')}<b>${esc(t('claude.missingTitle'))}</b></div>
      <div class="claude-missing__text">${esc(t('claude.missingText'))}</div>
      ${ui.installError ? `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(ui.installError)}</span></div>` : ''}
      <div class="claude-missing__actions">
        <button class="btn btn--primary btn--sm" data-act="install-claude" ${ui.installing || !term ? 'disabled' : ''}>${esc(t('claude.install'))}</button>
        <button class="btn btn--ghost btn--sm" data-act="open-link" data-link="claudeDocs">${esc(t('claude.docs'))}</button>
        <button class="btn btn--ghost btn--sm" data-act="recheck-claude">${esc(t('claude.recheck'))}</button>
      </div>
      ${ui.installing ? `<div class="claude-missing__hint">${esc(t('claude.installHint'))}</div>` : ''}`);
  }
  const composer = $('composer');
  composer.classList.toggle('composer--error', !!ui.launchError);
  composer.classList.toggle('composer--launching', ui.launching);
  const errEl = $('composer-error');
  errEl.hidden = !ui.launchError;
  if (ui.launchError) setHTML(errEl, `${icon('i-alert', 'icon icon--sm')}<span>${esc(ui.launchError.code === 'claudeNotFound' ? t('term.warnClaude') : ui.launchError.text)}</span>`);
  if (term) {
    const lead = esc(t(ui.launching ? 'term.opening' : 'term.openIn', { terminal: '\u0000' })).replace('\u0000', `<b>${esc(term.name)}</b>`);
    setHTML($('composer-target'), `${lead} · <span class="truncate" title="${esc(dir || '')}">${esc(dir ? shortPath(dir) : t('term.pickFolder'))}</span>`);
  } else {
    setHTML($('composer-target'), esc(t('term.noTerminal')));
  }
  const envBtn = $('env-btn');
  envBtn.setAttribute('aria-label', `${t('tab.terminal')}: ${term ? term.name : '—'}`);
  envBtn.title = `${t('term.menuTitle')}: ${term ? term.name : '—'}`;
  envBtn.setAttribute('aria-expanded', String(ui.menuOpen));
  const prompt = $('prompt');
  prompt.readOnly = ui.launching;   // не disabled: у disabled-поля пропадает фокус и после запуска ввод «зависает»
  const send = $('send');
  send.disabled = ui.launching || !prompt.value.trim() || !term || !dir || missing;
  setHTML(send, ui.launching ? '<span class="spinner"></span>' : icon('i-arrow-up'));

  const menu = $('env-menu');
  menu.hidden = !ui.menuOpen;
  if (ui.menuOpen) {
    setHTML(menu, `<li class="env-menu__label" role="presentation">${esc(t('term.menuTitle'))}</li>`
      + S.terminals.map((x, i) => {
        const [g, c] = GLYPHS[x.id] || ['>', '#444'];
        return `<li><button class="env-menu__item${i === ui.menuIndex ? ' is-hover' : ''}" role="menuitemradio" aria-checked="${!!term && x.id === term.id}" data-term="${esc(x.id)}">
          <span class="term-glyph" style="background:${c}">${esc(g)}</span><span class="env-menu__name">${esc(x.name)}</span>
          ${icon('i-check', 'icon env-menu__check')}</button></li>`;
      }).join('')
      + `<li class="env-menu__sep" role="separator"></li><li class="env-menu__label" role="presentation">${esc(t('term.installedOnly'))}</li>`);
  }
}

function autosize() {
  const p = $('prompt');
  p.style.height = 'auto';
  p.style.height = Math.min(96, p.scrollHeight) + 'px';
}

function updateHold() {
  if (ROLE !== 'panel') return;
  widget.setHold(!!$('prompt').value.trim() || !!(ui.team && ui.tab === 'team' && ui.team.dirty) || ui.menuOpen || ui.launching || !!ui.allowMenu);
}

async function installClaude() {
  const term = currentTerminal();
  if (!term || ui.installing) return;
  ui.installing = true; ui.installError = null; render();
  try {
    await widget.installClaude({ terminal: term.id });
  } catch (e) {
    ui.installError = errText(e);
    ui.installing = false;
  }
  render();
}

async function launch() {
  const prompt = $('prompt').value.trim();
  const term = currentTerminal();
  const dir = currentDir();
  if (!prompt || !term || !dir || ui.launching) return;
  ui.launching = true; ui.launchError = null; ui.menuOpen = false;
  render();
  try {
    const r = await widget.launch({ terminal: term.id, cwd: dir, prompt });
    $('prompt').value = '';
    autosize();
    // r.warning === 'claudeNotFound': main уже выставил state.claude.installed = false, панель покажет карточку установки.
  } catch (e) {
    ui.launchError = { text: errText(e) };
  } finally {
    ui.launching = false;
    updateHold();
    render();
    $('prompt').focus({ preventScroll: true });
  }
}

// ---------- вкладка «Настройки» ----------

// Подэкран «Поддержать проект» (внутри настроек): реквизиты из main/links.js, адрес показывается и копируется целиком.
function donateView() {
  const addr = S.links.usdtTrc20;
  return `<div class="settings-group">
    <div class="setting-row"><div class="setting-row__text"><div class="setting-row__label">${esc(t('about.donate'))}</div></div>
      <button class="btn btn--ghost btn--sm" data-act="donate-close">${esc(t('donate.back'))}</button></div>
    <div class="setting-row"><div class="setting-row__text"><div class="setting-row__label">GitHub Sponsors</div></div>
      <button class="btn btn--primary btn--sm" data-act="open-link" data-link="sponsors">${esc(t('donate.sponsors'))}</button></div>
    <div class="setting-row setting-row--stack">
      <div class="setting-row__label">${esc(t('donate.usdt'))}</div>
      <div style="display:flex;gap:8px;align-items:center"><span class="code" style="flex:1;min-width:0;word-break:break-all;user-select:all" id="usdt-addr">${esc(addr)}</span>
        <button class="btn btn--secondary btn--sm" data-act="copy-usdt">${esc(ui.usdtCopied ? t('donate.copied') : t('donate.copy'))}</button></div>
    </div>
  </div>
  <div style="padding:10px 0"><div class="setting-note" role="alert">${icon('i-alert', 'icon icon--sm')}<span>${esc(t('donate.warning'))}</span></div></div>
  <div class="setting-row__hint" style="padding:0 4px">${esc(t('donate.thanks'))} <a href="#" data-act="open-link" data-link="repo" style="color:var(--c-brand)">${esc(t('donate.repo'))}</a></div>`;
}

// Подсказки для Linux (D-21): факты приходят из main (S.linux), закрытые хранятся в prefs.hintsDismissed.
function linuxHints() {
  const L = S.linux;
  if (!L) return '';
  const gone = (S.prefs && S.prefs.hintsDismissed) || [];
  const keys = [];
  if (L.wayland) keys.push('wayland');
  if (L.noWindowTools) keys.push('tools');
  if (L.gnome) keys.push('tray');
  keys.push('compositor');
  const note = (k) => `<div class="setting-note" role="status">${icon('i-alert', 'icon icon--sm')}<span>${esc(t('linux.' + k))}</span><button class="btn btn--secondary btn--sm" data-act="dismiss-hint" data-hint="${k}">${esc(t('linux.gotIt'))}</button></div>`;
  const list = keys.filter((k) => !gone.includes(k));
  return list.length ? `<div style="padding:0 12px 10px;display:flex;flex-direction:column;gap:8px">${list.map(note).join('')}</div>` : '';
}

function renderSettings() {
  const body = $('settings-body');
  const a = document.activeElement;
  if (body.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT')) return; // не мешаем вводу
  const h = S.hooks;
  const err = hooksErrorText();
  let hooksRow;
  if (h.status === 'installed') {
    hooksRow = `<div class="setting-row__status"><span class="status-dot is-working" style="width:6px;height:6px;box-shadow:none;animation:none"></span>${esc(t('hooks.connected'))}</div>
      ${h.backup ? `<div class="setting-row__path" title="${esc(h.backup)}">${esc(t('hooks.backup', { path: shortPath(h.backup) }))}</div>` : ''}`;
  } else if (err) {
    hooksRow = `<div class="setting-row__status setting-row__status--error">${icon('i-alert', 'icon icon--xs')}${esc(err)}</div>`;
  } else {
    hooksRow = `<div class="setting-row__status setting-row__status--off"><span class="status-dot is-idle" style="width:6px;height:6px"></span>${esc(h.status === 'partial' ? t('hooks.partial') : t('hooks.notConnected'))}</div>`;
  }
  const dis = ui.hooksBusy ? 'disabled' : '';
  const hooksBtn = h.status === 'installed'
    ? `<button class="btn btn--secondary btn--sm" data-act="uninstall-hooks" ${dis}>${esc(t('hooks.disconnect'))}</button>`
    : err ? `<button class="btn btn--secondary btn--sm" data-act="install-hooks" ${dis}>${esc(t('hooks.retry'))}</button>`
    : `<button class="btn btn--primary btn--sm" data-act="install-hooks" ${dis}>${esc(t('hooks.connect'))}</button>`;
  const sw = (key, on, label) => `<button class="switch" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-switch="${key}"></button>`;
  const p = S.prefs;
  const langOpts = [['system', t('set.languageSystem')], ...cwI18n.LANGS.map((l) => [l, (window.I18N[l] || {})['_meta.language'] || l])]
    .map(([v, n]) => `<option value="${esc(v)}" ${v === (p.language || 'system') ? 'selected' : ''}>${esc(n)}</option>`).join('');
  body.classList.add('panel__body--dense');
  if (ui.donate) return setHTML(body, donateView());
  setHTML(body, `
    ${linuxHints()}
    <div class="section-label">${esc(t('section.claudeCode'))}</div>
    <div class="settings-group">
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.hooks'))}</div>${hooksRow}</div>
        ${hooksBtn}
      </div>
      ${S.hooks.status === 'installed' && S.usage ? `<div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.usage'))}</div><div class="setting-row__hint">${esc(t('set.usageHint'))}</div>${S.usage.status === 'error' ? `<div class="setting-row__status setting-row__status--error">${icon('i-alert', 'icon icon--xs')}${esc(String(S.usage.error || '').replace(/^\[badjson:\d+\]\s*/, ''))}</div>` : ''}</div>
        <button class="btn btn--${S.usage.status === 'installed' ? 'secondary' : 'primary'} btn--sm" data-act="${S.usage.status === 'installed' ? 'uninstall-usage' : 'install-usage'}" ${ui.usageBusy ? 'disabled' : ''}>${esc(t(S.usage.status === 'installed' ? 'usage.disconnect' : 'usage.connect'))}</button>
      </div>` : ''}
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.answerPermissions'))}</div><div class="setting-row__hint">${esc(t('set.answerPermissionsHint'))}</div></div>
        ${sw('answerPermissions', p.answerPermissions, t('set.answerPermissions'))}
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.timeout'))}</div><div class="setting-row__hint">${esc(t('set.timeoutHint'))}</div></div>
        <label class="num-field"><input type="text" inputmode="numeric" id="timeout" value="${p.permissionTimeoutSec}" aria-label="${esc(t('set.timeout'))}"><span>${esc(t('set.secondsUnit'))}</span></label>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.expandOnQuestion'))}</div></div>
        ${sw('expandOnQuestion', p.expandOnQuestion, t('set.expandOnQuestion'))}
      </div>
    </div>
    ${panelGroup(p)}
    ${codexGroup()}
    <div class="section-label">${esc(t('section.notifications'))}</div>
    <div class="settings-group">
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.dnd'))}</div><div class="setting-row__hint">${esc(t('set.dndHint'))}</div></div>
        ${sw('dnd', p.dnd, t('set.dnd'))}
      </div>
      <div class="setting-row${p.dnd ? ' is-disabled' : ''}">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.notifyDone'))}</div><div class="setting-row__hint">${esc(t(p.dnd ? 'set.disabledInDnd' : 'set.notifyDoneHint'))}</div></div>
        ${sw('notifyDone', p.notifyDone, t('set.notifyDone')).replace('<button', p.dnd ? '<button disabled' : '<button')}
      </div>
      ${p.notifBlocked ? `<div style="padding:0 12px 10px"><div class="setting-note" role="status">${icon('i-alert', 'icon icon--sm')}<span>${esc(t('set.notifBlockedHint'))}</span><button class="btn btn--secondary btn--sm" data-act="open-notif-settings">${esc(t('set.notifOpenSettings'))}</button></div></div>` : ''}
      <div class="setting-row${p.dnd ? ' is-disabled' : ''}">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.soundDone'))}</div><div class="setting-row__hint">${esc(t(p.dnd ? 'set.disabledInDnd' : 'set.soundDoneHint'))}</div></div>
        ${sw('soundDone', p.soundDone, t('set.soundDone')).replace('<button', p.dnd ? '<button disabled' : '<button')}
      </div>
      <div class="setting-row${p.dnd ? ' is-disabled' : ''}">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.sound'))}</div><div class="setting-row__hint">${esc(t(p.dnd ? 'set.disabledInDnd' : 'set.soundHint'))}</div></div>
        <div class="setting-row__aside"><button class="btn btn--ghost btn--sm btn--always" data-act="sound-test">${esc(t('set.soundTest'))}</button>${sw('soundOnQuestion', p.soundOnQuestion, t('set.sound')).replace('<button', p.dnd ? '<button disabled' : '<button')}</div>
      </div>
    </div>
    <div class="section-label">${esc(t('section.widget'))}</div>
    <div class="settings-group">
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.language'))}</div></div>
        <select class="select" id="language" aria-label="${esc(t('set.language'))}">${langOpts}</select>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.defaultTerminal'))}</div></div>
        <select class="select" id="default-terminal" aria-label="${esc(t('set.defaultTerminal'))}">
          ${S.terminals.map((x) => `<option value="${esc(x.id)}" ${x.id === p.defaultTerminal ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        </select>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.autostart'))}</div></div>
        ${sw('openAtLogin', p.openAtLogin, t('set.autostart'))}
      </div>
    </div>
    <div class="section-label">${esc(t('section.about'))}</div>
    <div class="settings-group">
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">Hive</div><div class="setting-row__hint">${esc(t('about.version', { version: S.version }))}</div></div>
        <button class="btn btn--secondary btn--sm" data-act="open-link" data-link="repo">${esc(t('about.repo'))}</button>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.checkUpdates'))}</div><div class="setting-row__hint">${esc(t(S.update && S.update.mode === 'auto' ? 'set.checkUpdatesHintAuto' : 'set.checkUpdatesHint'))}</div></div>
        ${sw('checkUpdates', p.checkUpdates, t('set.checkUpdates'))}
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('update.check.now'))}</div>${ui.updateCheck ? `<div class="setting-row__hint" role="status">${esc(t('update.check.' + ui.updateCheck))}</div>` : ''}</div>
        <button class="btn btn--secondary btn--sm" data-act="update-check"${ui.updateCheck === 'busy' ? ' disabled' : ''}>${esc(t(ui.updateCheck === 'busy' ? 'update.check.busy' : 'update.check.now'))}</button>
      </div>
      <div class="setting-row"><div class="setting-row__text"><div class="setting-row__label">${esc(t('about.license'))}</div></div><button class="btn btn--ghost btn--sm" data-act="open-link" data-link="license">MIT</button></div>
      <button class="setting-row setting-row--link" data-act="donate-open"><div class="setting-row__text"><div class="setting-row__label">${esc(t('about.donate'))}</div></div>${icon('i-chevron-right', 'icon icon--sm')}</button>
    </div>
    <div class="settings-footer">
      <button class="btn btn--danger btn--sm" data-act="quit">${esc(t('set.quit'))}</button>
      <span class="version">v${esc(S.version)}</span>
    </div>`);
}

const COLLAPSE_DELAYS = [500, 1000, 2000, 5000, 10000];
const EXPAND_DELAYS = [0, 150, 250, 400, 700];
const PANEL_DIMS = { compact: '320 × 420', normal: '360 × 480', large: '420 × 600' };

function segmented(key, items, current, { fill = false, disabled = false, label = '' } = {}) {
  return `<div class="segmented${fill ? ' segmented--fill' : ''}" role="radiogroup" aria-label="${esc(label)}">${items.map(([v, text, title]) =>
    `<button role="radio" aria-checked="${v === current}" data-seg="${key}" data-value="${esc(v)}"${title ? ` title="${esc(title)}"` : ''}${disabled ? ' disabled' : ''}>${esc(text)}</button>`).join('')}</div>`;
}

function panelGroup(p) {
  const nf = new Intl.NumberFormat(L.htmlLang);
  const sw = (key, on, label) => `<button class="switch" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-switch="${key}"></button>`;
  const delays = COLLAPSE_DELAYS.map((ms) => [ms, `${nf.format(ms / 1000)} ${t('set.secondsUnit')}`]);
  const clickMode = p.openMode === 'click';
  const opens = EXPAND_DELAYS.map((ms) => `<option value="${ms}" ${ms === p.expandDelayMs ? 'selected' : ''}>${esc(`${nf.format(ms)} ${t('set.msUnit')}`)}</option>`).join('');
  return `<div class="section-label">${esc(t('set.sectionPanel'))}</div>
    <div class="settings-group">
      <div class="setting-row setting-row--stack">
        <div class="setting-row__head"><span class="setting-row__label">${esc(t('set.openMode'))}</span></div>
        ${segmented('openMode', [['hover', t('set.openModeHover')], ['click', t('set.openModeClick')]], p.openMode, { fill: true, label: t('set.openMode') })}
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.keepOpen'))}</div><div class="setting-row__hint">${esc(t('set.keepOpenHint'))}</div></div>
        ${sw('pinned', p.pinned, t('set.keepOpen'))}
      </div>
      <div class="setting-row setting-row--stack${clickMode ? ' is-disabled' : ''}">
        <div class="setting-row__head"><span class="setting-row__label"${p.pinned && !clickMode ? ' style="color:var(--text-3)"' : ''}>${esc(t('set.closeDelay'))}</span><span class="setting-row__hint">${esc(t(clickMode ? 'set.disabledInClickMode' : p.pinned ? 'set.closeDelayDisabled' : 'set.closeDelayHint'))}</span></div>
        ${segmented('collapseDelayMs', delays, p.collapseDelayMs, { fill: true, disabled: p.pinned || clickMode, label: t('set.closeDelay') })}
      </div>
      <div class="setting-row${clickMode ? ' is-disabled' : ''}">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.openDelay'))}</div><div class="setting-row__hint">${esc(t(clickMode ? 'set.disabledInClickMode' : 'set.openDelayHint'))}</div></div>
        <select class="select" id="expand-delay"${clickMode ? ' disabled' : ''} aria-label="${esc(t('set.openDelay'))}">${opens}</select>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.iconSize'))}</div></div>
        ${segmented('iconSize', [['s', 'S', '44 px'], ['m', 'M', '52 px'], ['l', 'L', '64 px']], p.iconSize, { label: t('set.iconSize') })}
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.iconPosition'))}</div></div>
        <button class="btn btn--secondary btn--sm" data-act="reset-position">${esc(t('set.reset'))}</button>
      </div>
      <div class="setting-row">
        <div class="setting-row__text"><div class="setting-row__label">${esc(t('set.hotkey'))}</div>${ui.hotkeyErr ? `<div class="setting-row__status setting-row__status--error">${icon('i-alert', 'icon icon--xs')}${esc(t('set.hotkeyTaken'))}</div>` : `<div class="setting-row__hint">${esc(t('set.hotkeyHint'))}</div>`}</div>
        <button class="hotkey-field${ui.hotkeyRec ? ' hotkey-field--recording' : ''}${ui.hotkeyErr ? ' hotkey-field--error' : ''}" data-act="hotkey-record" aria-label="${esc(t('set.hotkey'))}">${esc(ui.hotkeyRec ? t('set.hotkeyRecording') : cwHotkeys.display(p.hotkey, S.platform) || '—')}</button>
      </div>
      <div class="setting-row setting-row--stack">
        <div class="setting-row__head"><span class="setting-row__label">${esc(t('set.panelSize'))}</span><span class="setting-row__value">${p.panelCustom ? `${p.panelCustom.width} × ${p.panelCustom.height}` : (PANEL_DIMS[p.panelSize] || '')}</span></div>
        ${segmented('panelSize', [['compact', t('set.panelCompact')], ['normal', t('set.panelNormal')], ['large', t('set.panelLarge')]], p.panelCustom ? null : p.panelSize, { fill: true, label: t('set.panelSize') })}
      </div>
    </div>`;
}

// ---------- общий рендер ----------

function render() {
  if (!S) return;
  applyLanguage();
  renderOrb();
  if (ROLE === 'orb' || !ui.expanded) return;
  renderNav();
  if (ui.tab === 'status') renderStatus();
  else if (ui.tab === 'terminal') renderTerminal();
  else if (ui.tab === 'team') renderTeam();
  else renderSettings();
  focusYesIfKbd();
}

// Панель открыта сочетанием: фокус на «Да» первой карточки, как только она появилась (DEV-23).
function focusYesIfKbd() {
  if (!ui.kbdFocus || !document.body.classList.contains('cw--kbd') || ui.tab !== 'status') return;
  const y = document.querySelector('[data-q] [data-act="allow"]');
  if (!y) return;
  ui.kbdFocus = false;
  y.focus({ preventScroll: true });
}

// Шестерёнка — переключатель: повторный клик/Esc возвращает вкладку, открытую до настроек.
function toggleSettings() {
  if (ui.tab === 'settings') return setTab(ui.tabBeforeSettings || 'status');
  ui.tabBeforeSettings = ui.tab;
  return setTab('settings');
}

function setTab(tab) {
  ui.tab = tab;
  ui.menuOpen = false;
  render();
  if (tab === 'terminal') { widget.checkClaude().catch(() => {}); setTimeout(() => $('prompt').focus({ preventScroll: true }), 0); }
}

async function hooksAction(install) {
  ui.hooksBusy = true; ui.hooksError = null; render();
  try {
    await (install ? widget.installHooks() : widget.uninstallHooks());
  } catch (e) {
    ui.hooksError = errText(e);
  } finally { ui.hooksBusy = false; render(); }
}

async function codexAction(install) {
  ui.codexBusy = true; ui.codexError = null; render();
  try { await (install ? widget.installCodex() : widget.uninstallCodex()); } catch (e) { ui.codexError = errText(e); } finally { ui.codexBusy = false; render(); }
}

async function usageAction(install) {
  ui.usageBusy = true; render();
  try { await (install ? widget.installUsage() : widget.uninstallUsage()); } catch (e) { /* ошибка приходит в S.usage.error */ } finally { ui.usageBusy = false; render(); }
}

async function respond(id, act, opt) {
  ui.responded.set(id, act === 'terminal' ? 'term' : act);
  if (Number.isInteger(opt)) {
    const q = S.questions.find((x) => x.id === id);
    if (q && q.options[opt]) ui.respondedOpt.set(id, { ...q.options[opt], cwd: q.sessionCwd });
  }
  ui.allowMenu = null; updateHold();
  render();
  try {
    const ok = await widget.respond(id, act, opt);
    if (!ok && act !== 'terminal') {
      ui.responded.delete(id); ui.respondedOpt.delete(id);
      ui.errors.set(id, t('q.sendError', { reason: t('q.sessionEnded') }));
      render();
    }
  } catch (e) {
    ui.responded.delete(id); ui.respondedOpt.delete(id);
    ui.errors.set(id, t('q.sendError', { reason: errText(e) }));
    render();
  }
}

// ---------- события ----------

function onClick(e) {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    // В закреплённой панели повторный клик по активной вкладке «Статус» сворачивает её.
    if (tab.dataset.tab === 'status' && ui.tab === 'status' && S.prefs.pinned) return widget.collapse();
    if (tab.dataset.tab === 'settings') return toggleSettings();
    return setTab(tab.dataset.tab);
  }

  const seg = e.target.closest('[data-seg]');
  if (seg && !seg.disabled) {
    const key = seg.dataset.seg;
    const v = key === 'collapseDelayMs' ? Number(seg.dataset.value) : seg.dataset.value;
    S.prefs = { ...S.prefs, [key]: v };
    widget.setPref(key, v);
    return render();
  }

  const subj = e.target.closest('[data-subject]');
  if (subj && !window.getSelection().toString()) {
    const id = subj.dataset.subject;
    if (ui.expandedSubjects.has(id)) ui.expandedSubjects.delete(id); else ui.expandedSubjects.add(id);
    return render();
  }

  const qa = e.target.closest('[data-act]');
  const card = e.target.closest('[data-q]');
  if (qa && qa.dataset.act === 'allow-menu' && card) { const id = card.dataset.q; ui.allowMenu = ui.allowMenu === id ? null : id; updateHold(); return render(); }
  if (qa && qa.dataset.act === 'allow-opt' && card) return respond(card.dataset.q, 'allow', Number(qa.dataset.opt));
  if (qa && card && ['allow', 'deny', 'terminal'].includes(qa.dataset.act)) return respond(card.dataset.q, qa.dataset.act);
  if (ui.allowMenu) { ui.allowMenu = null; updateHold(); render(); }

  const ga = e.target.closest('[data-ghost-act]');
  if (ga) {
    const g = e.target.closest('[data-ghost]');
    if (g) ui.ghosts.delete(g.dataset.ghost);
    if (ga.dataset.session) widget.focusSession(ga.dataset.session).catch(() => {});
    return render();
  }
  const ghost = e.target.closest('[data-ghost]');
  if (ghost) { ui.ghosts.delete(ghost.dataset.ghost); return render(); }

  // Клик по строке сессии раскрывает/сворачивает подробности; окно — кнопкой «Открыть окно».
  const row = e.target.closest('[data-row]');
  if (row) {
    const id = row.dataset.row;
    ui.openSession = ui.openSession === id ? null : id;
    ui.justOpened = ui.openSession;
    return render();
  }

  const dirBtn = e.target.closest('[data-dir]');
  if (dirBtn) { ui.dir = dirBtn.dataset.dir; ui.launchError = null; return render(); }

  const termBtn = e.target.closest('[data-term]');
  if (termBtn) return chooseTerminal(termBtn.dataset.term);

  const sw = e.target.closest('[data-switch]');
  if (sw) {
    const v = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(v));
    widget.setPref(sw.dataset.switch, v);
    S.prefs = { ...S.prefs, [sw.dataset.switch]: v };
    if (sw.dataset.switch === 'pinned' || sw.dataset.switch === 'dnd') render();
    return;
  }

  if (e.target.closest('#env-btn')) {
    ui.menuOpen = !ui.menuOpen;
    const cur = currentTerminal();
    ui.menuIndex = Math.max(0, S.terminals.findIndex((x) => cur && x.id === cur.id));
    updateHold();
    return render();
  }
  if (ui.menuOpen && !e.target.closest('#env-menu')) { ui.menuOpen = false; updateHold(); render(); }

  if (!qa) return;
  switch (qa.dataset.act) {
    case 'hotkey-record': ui.hotkeyRec = true; ui.hotkeyErr = null; return render();
    case 'update-check':
      ui.updateCheck = 'busy'; render();
      widget.updateCheck().then((r) => { ui.updateCheck = ['uptodate', 'error', 'available', 'downloading', 'ready'].includes(r) ? r : null; render(); }).catch(() => { ui.updateCheck = 'error'; render(); });
      return;
    case 'update-install': widget.updateInstall(); return;
    case 'update-download': widget.updateDownload(); return;
    case 'update-dismiss': S.update = { ...S.update, status: 'idle', version: null }; widget.updateDismiss(); return render();
    case 'donate-open': ui.donate = true; ui.usdtCopied = false; return render();
    case 'donate-close': ui.donate = false; return render();
    case 'copy-usdt': widget.copyUsdt(); ui.usdtCopied = true; render(); setTimeout(() => { ui.usdtCopied = false; render(); }, 2500); return;
    case 'open-link': widget.openLink(qa.dataset.link); return;
    case 'install-claude': return installClaude();
    case 'recheck-claude': return widget.checkClaude().then(() => render()).catch(() => {});
    case 'dismiss-hint': S.prefs = { ...S.prefs, hintsDismissed: [...((S.prefs && S.prefs.hintsDismissed) || []), qa.dataset.hint] }; widget.setPref('dismissHint', qa.dataset.hint); return render();
    case 'open-notif-settings': widget.openNotifSettings(); return;
    case 'sound-test': widget.playSound(); return;
    case 'welcome-ok': S.prefs = { ...S.prefs, welcomeSeen: true }; widget.setPref('welcomeSeen', true); return render();
    case 'dnd-off': S.prefs = { ...S.prefs, dnd: false }; widget.setPref('dnd', false); return render();
    case 'install-hooks': return hooksAction(true);
    case 'uninstall-hooks': return hooksAction(false);
    case 'install-codex': return codexAction(true);
    case 'uninstall-codex': return codexAction(false);
    case 'install-usage': return usageAction(true);
    case 'uninstall-usage': return usageAction(false);
    case 'dismiss-usage-hint': S.prefs = { ...S.prefs, usageHintDismissed: true }; widget.setPref('usageHintDismissed', true); return render();
    case 'focus-session': if (qa.dataset.sid) widget.focusSession(qa.dataset.sid).catch(() => {}); return;
    case 'pin': S.prefs = { ...S.prefs, pinned: !S.prefs.pinned }; widget.setPref('pinned', S.prefs.pinned); return render();
    case 'more': ui.showAllQuestions = true; return render();
    case 'agents': ui.agentsOpen = !ui.agentsOpen; return render();
    case 'new-session': return setTab('terminal');
    case 'browse':
      return widget.pickFolder().then((d) => { if (d) { ui.dir = d; ui.launchError = null; render(); } });
    case 'reset-position': return widget.resetPosition();
    case 'quit': return widget.quit();
    default:
  }
}

function chooseTerminal(id) {
  ui.terminal = id;
  ui.menuOpen = false;
  ui.launchError = null;
  widget.setPref('defaultTerminal', id);
  updateHold();
  render();
  $('prompt').focus({ preventScroll: true });
}

// Самый старый вопрос, на который можно ответить из панели (DEV-23).
function oldestQuestion() {
  if (!S.prefs.answerPermissions) return null;
  return S.questions.filter((q) => q.kind === 'permission').sort((a, b) => a.createdAt - b.createdAt)[0] || null;
}

function answerByKey(q, act) {
  const card = document.querySelector(`[data-q="${CSS.escape(q.id)}"] [data-act="${act}"]`);
  if (card) card.click();
}

async function recordHotkey(e) {
  e.preventDefault(); e.stopPropagation();
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;   // ждём основную клавишу
  if (e.key === 'Escape') { ui.hotkeyRec = false; return render(); }
  let acc = null;
  if (e.key === 'Backspace' || e.key === 'Delete') acc = '';
  else acc = cwHotkeys.fromEvent(e, S.platform);
  if (acc === null) return;
  ui.hotkeyRec = false;
  const r = await widget.setHotkey(acc);
  ui.hotkeyErr = r.ok ? null : r.error;
  if (r.ok) S.prefs = { ...S.prefs, hotkey: r.hotkey };
  render();
}

function onKey(e) {
  if (ui.menuOpen) {
    const n = S.terminals.length;
    if (e.key === 'ArrowDown') { ui.menuIndex = (ui.menuIndex + 1) % n; e.preventDefault(); return render(); }
    if (e.key === 'ArrowUp') { ui.menuIndex = (ui.menuIndex - 1 + n) % n; e.preventDefault(); return render(); }
    if (e.key === 'Enter') { e.preventDefault(); return chooseTerminal(S.terminals[ui.menuIndex].id); }
    if (e.key === 'Escape') { ui.menuOpen = false; updateHold(); e.preventDefault(); return render(); }
  }
  if (ui.hotkeyRec) return recordHotkey(e);
  const act = cwHotkeys.panelAction(e, S.platform);
  if (act && ui.expanded && ROLE === 'panel' && !(act === 'deny' && /^(INPUT|TEXTAREA)$/.test(e.target.tagName))) {
    const q = oldestQuestion();
    const go = { allow: 'allow', deny: 'deny', terminal: 'terminal' }[act];
    if (go) { if (!q) return; e.preventDefault(); return answerByKey(q, go); }
    e.preventDefault();
    return act === 'tab-settings' ? toggleSettings() : setTab(act.slice(4));
  }
  if (e.key === 'Escape' && ui.allowMenu) { e.preventDefault(); ui.allowMenu = null; updateHold(); return render(); }
  if (e.key === 'Escape' && ui.openSession && ui.tab === 'status') { e.preventDefault(); ui.openSession = null; return render(); }
  if (e.key === 'Escape' && ui.tab === 'settings' && ui.donate) { e.preventDefault(); ui.donate = false; return render(); }
  if (e.key === 'Escape' && ui.tab === 'settings') { e.preventDefault(); return toggleSettings(); }
  if (e.key === 'Escape' && ui.expanded && !e.defaultPrevented) { e.preventDefault(); widget.collapse(); return; }
  if (e.target.id === 'prompt' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    launch();
  }
  if (e.target.id === 'timeout' && e.key === 'Enter') e.target.blur();
}

function setupOrb() {
  const orb = $('orb');
  orb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    orb.setPointerCapture(e.pointerId);
    widget.dragStart();
  });
  const end = () => widget.dragEnd();
  orb.addEventListener('pointerup', end);
  orb.addEventListener('pointercancel', end);
  // Захват указателя потерян (окно сменилось, Windows перехватил мышь) — mouseup не придёт, завершаем сами.
  orb.addEventListener('lostpointercapture', end);
  orb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') widget.toggle(); });
}

// Пришёл ответ Claude на запрос — раскрыть карточку этой сессии, чтобы он был виден сразу.
// Не трогаем, если пользователь уже что-то раскрыл; каждый ответ раскрывается один раз.
function autoOpenReply() {
  if (ROLE !== 'panel' || !ui.expanded || ui.tab !== 'status' || ui.openSession || !S) return;
  const next = S.sessions
    .filter((x) => x.reply && x.replyAt && (ui.repliesOpened.get(x.id) || 0) < x.replyAt)
    .sort((x, y) => y.replyAt - x.replyAt)[0];
  if (!next) return;
  ui.repliesOpened.set(next.id, next.replyAt);
  ui.openSession = next.id;
  ui.justOpened = next.id;
}

// AC-13: два окна с одной страницей. #orb — иконка (всегда на месте), #panel — панель рядом с ней.
function applyMode(m) {
  const orb = $('orb');
  const panel = $('panel');
  if (m.expanded) {
    ui.expanded = true;
    orb.classList.add('is-open'); orb.setAttribute('aria-expanded', 'true');
    if (ROLE !== 'panel') return;
    const fresh = panel.hidden || m.animate !== false;
    panel.hidden = false;
    panel.dataset.side = m.side || 'bottom';
    panel.classList.remove('is-closing');
    document.body.classList.toggle('cw--kbd', !!m.kbd);
    if (m.kbd) ui.kbdFocus = true;
    if (fresh) { panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = ''; }
    autoOpenReply();
    render();
  } else {
    ui.expanded = false;
    orb.classList.remove('is-open'); orb.setAttribute('aria-expanded', 'false');
    if (ROLE !== 'panel') return;
    ui.menuOpen = false;
    ui.showAllQuestions = false;
    ui.openSession = null;
    ui.hotkeyRec = false;
    document.body.classList.remove('cw--kbd');
    panel.classList.add('is-closing');
    setTimeout(() => {
      if (ui.expanded) return;
      panel.hidden = true;
      panel.classList.remove('is-closing');
      if (document.activeElement) document.activeElement.blur();
    }, 120);
  }
}

function init() {
  document.body.classList.add(`role-${ROLE}`);
  setupOrb();
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  // Поля ввода требуют фокуса окна (на Windows окно по умолчанию не фокусируемое).
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('textarea, input, select')) widget.wantFocus();
  });
  // Размер панели: тянем за край или угол (курсор ведёт main).
  const resizeBox = document.querySelector('.resize');
  if (resizeBox) {
    resizeBox.addEventListener('pointerdown', (e) => {
      const edge = e.target.dataset && e.target.dataset.edge;
      if (!edge || e.button !== 0) return;
      e.preventDefault();
      try { e.target.setPointerCapture(e.pointerId); } catch {}
      widget.resizeStart(edge);
    });
    const end = () => widget.resizeEnd();
    resizeBox.addEventListener('pointerup', end);
    resizeBox.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
  }
  initTeam();
  const prompt = $('prompt');
  prompt.addEventListener('input', () => { autosize(); updateHold(); ui.launchError = null; renderTerminal(); });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'default-terminal') { ui.terminal = e.target.value; widget.setPref('defaultTerminal', e.target.value); }
    if (e.target.id === 'expand-delay') { widget.setPref('expandDelayMs', Number(e.target.value)); e.target.blur(); }
    if (e.target.id === 'language') { widget.setPref('language', e.target.value); e.target.blur(); }
    if (e.target.id === 'timeout') {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v)) widget.setPref('permissionTimeoutSec', v);
    }
  });
  widget.onMode(applyMode);
  widget.onGotoTab((tab) => { if (ROLE === 'panel' && ['status', 'terminal', 'team', 'settings'].includes(tab)) setTab(tab); });
  const onState = (s) => { S = s; if (s.claude && s.claude.installed) { ui.installing = false; ui.installError = null; } trackQuestions(); autoOpenReply(); render(); };
  widget.onState(onState);
  widget.getState().then(onState);
  let orbTick = 0;
  // Часы: обновляем только текст времени; HTML меняется лишь при смене «призраков».
  setInterval(() => {
    if (!S) return;
    if (tickGhosts()) render();
    else if (ui.expanded) tickTimes();
    if (++orbTick % 15 === 0) renderOrb(); // «долго ждём» наступает со временем, без нового события
  }, 1000);
}

init();
