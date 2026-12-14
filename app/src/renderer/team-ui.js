'use strict';
/* global widget, cwI18n, updateHold, $, esc, t, S, ui, icon, setHTML, shortPath, baseName, errText, render */
// Вкладка «Команда»: агенты, навыки и режим оркестратора → файлы Claude Code (см. src/main/team.js).
// Подключается до app.js; обращается к его глобальным функциям только во время вызова.
// Черновик живёт в ui.team и правится прямо в объекте (input не перерисовывает экран, чтобы не терять фокус).

const TEAM_MODELS = ['inherit', 'opus', 'sonnet', 'haiku'];

function teamState() {
  if (!ui.team) ui.team = { loaded: false, loading: false, scope: 'project', dir: null, cfg: null, screen: 'main', idx: -1, busy: false, dirty: false, result: null, errors: [], presets: null, tpl: null, exists: false, loadKey: '' };
  return ui.team;
}

// Открыли вкладку или сменили цель сохранения: подтянуть сохранённую конфигурацию.
async function teamEnsureLoaded() {
  const T = teamState();
  const dir = T.dir || ui.dir || (S.recentDirs && S.recentDirs[0]) || null;
  if (T.scope === 'project' && !T.dir && dir) T.dir = dir;
  const key = `${T.scope}|${T.scope === 'project' ? T.dir : ''}|${S.prefs.language}`;
  if (T.loading || (T.loaded && T.loadKey === key)) return;
  T.loading = true;
  const ru = cwI18n.resolveLang(S.prefs.language, [...(S.systemLocales || []), S.systemLocale]) === 'ru';
  try {
    if (!T.presets || T.presetsRu !== ru) { T.presets = await widget.teamPresets(ru ? 'ru' : 'en'); T.presetsRu = ru; }
    if (T.scope === 'project' && !T.dir) { T.cfg = null; T.exists = false; T.loadError = 'noFolder'; }
    else {
      const r = await widget.teamLoad({ scope: T.scope, dir: T.dir });
      T.loadError = r.ok ? null : r.error;
      T.cfg = r.ok ? r.config : null;
      T.exists = !!r.exists;
    }
    T.cfg && (T.cfg.lang = ru ? 'ru' : 'en');
    T.loaded = true; T.loadKey = key; T.dirty = false; T.result = null; T.errors = []; T.screen = 'main'; T.idx = -1;
  } catch (e) { T.loadError = errText(e); T.cfg = null; T.loaded = true; T.loadKey = key; } finally { T.loading = false; render(); }
}

function teamSelect(name, value, options, label) {
  return `<select class="select team-select" data-tf="${name}" aria-label="${esc(label)}">${options.map(([v, text]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
}

function teamSeg(key, items, current, label) {
  return `<div class="segmented segmented--fill" role="radiogroup" aria-label="${esc(label)}">${items.map(([v, text]) =>
    `<button role="radio" aria-checked="${v === current}" data-ta="${key}" data-v="${esc(v)}">${esc(text)}</button>`).join('')}</div>`;
}

const teamModelLabel = (m) => (m === 'inherit' ? t('team.modelInherit') : m);

function teamErrorText(e) {
  switch (e.code) {
    case 'name': return t('team.err.name');
    case 'duplicate': return t('team.err.duplicate', { name: e.name });
    case 'required': return t('team.err.required');
    case 'unknownSkill': return t('team.err.unknownSkill', { name: e.name });
    case 'noFolder': return t('team.err.noFolder');
    default: return t('team.err.generic');
  }
}

function teamMain(T) {
  const c = T.cfg;
  const pr = T.presets;
  const dirs = [...(S.recentDirs || [])];
  if (T.dir && !dirs.includes(T.dir)) dirs.unshift(T.dir);
  const folderRow = T.scope === 'project' ? `
      <div class="setting-row setting-row--stack">
        <div class="setting-row__head"><span class="setting-row__label">${esc(t('team.folder'))}</span></div>
        <div class="team-folder">
          <select class="select team-select" data-tf="dir" aria-label="${esc(t('team.folder'))}">
            ${dirs.length ? '' : `<option value="">${esc(t('term.pickFolder'))}</option>`}
            ${dirs.map((d) => `<option value="${esc(d)}" ${d === T.dir ? 'selected' : ''}>${esc(baseName(d))} — ${esc(shortPath(d))}</option>`).join('')}
          </select>
          <button class="btn btn--secondary btn--sm" data-ta="browse">${esc(t('term.chooseFolder'))}</button>
        </div>
      </div>` : '';
  const modeRows = pr.modes.map((m) => `<button class="team-mode" role="radio" aria-checked="${m.id === c.orchestrator.mode}" data-ta="mode" data-v="${esc(m.id)}">
      <span class="team-mode__name">${esc(m.label)}</span><span class="team-mode__hint">${esc(m.hint)}</span></button>`).join('');
  const agentRows = c.agents.map((a, i) => `<button class="team-item" data-ta="edit-agent" data-i="${i}">
      <span class="team-item__main"><span class="team-item__name">${esc(a.name)}</span><span class="team-item__desc">${esc(a.description)}</span></span>
      <span class="team-chip">${esc(teamModelLabel(a.model))}</span>${icon('i-chevron-right', 'icon icon--xs')}</button>`).join('');
  const skillRows = c.skills.map((s, i) => `<button class="team-item" data-ta="edit-skill" data-i="${i}">
      <span class="team-item__main"><span class="team-item__name">${esc(s.name)}</span><span class="team-item__desc">${esc(s.description)}</span></span>
      ${icon('i-chevron-right', 'icon icon--xs')}</button>`).join('');
  const tplAgents = pr.agents.filter((p) => !c.agents.some((a) => a.name === p.name));
  const tplSkills = pr.skills.filter((p) => !c.skills.some((s) => s.name === p.name));
  const tplMenu = (kind, list) => (T.tpl === kind ? `<div class="team-tpl" role="menu">${list.length
    ? list.map((p, i) => `<button role="menuitem" data-ta="tpl-${kind}" data-i="${i}"><b>${esc(p.name)}</b><span>${esc(p.description)}</span></button>`).join('')
    : `<div class="team-empty">${esc(t('team.noTemplates'))}</div>`}</div>` : '');
  const starter = !c.agents.length && !c.skills.length
    ? `<div class="team-starter"><div><b>${esc(t('team.starter'))}</b><div class="setting-row__hint">${esc(t('team.starterHint'))}</div></div>
        <button class="btn btn--primary btn--sm" data-ta="starter">${esc(t('team.starterBtn'))}</button></div>` : '';
  const modelHint = c.orchestrator.model !== 'inherit' ? `<div class="setting-row__hint team-cmd">claude --model ${esc(c.orchestrator.model)}</div>` : '';
  const adv = `<div class="team-adv">
      <button class="btn btn--ghost btn--sm" data-ta="adv" aria-expanded="${!!T.advOpen}">${esc(t('team.advanced'))} ${T.advOpen ? '▴' : '▾'}</button>
      ${T.advOpen ? `<div class="settings-group">
      <div class="setting-row"><div class="setting-row__text"><div class="setting-row__label">${esc(t('team.model'))}</div>${modelHint}</div>
        ${teamSelect('orch-model', c.orchestrator.model, TEAM_MODELS.map((m) => [m, teamModelLabel(m)]), t('team.model'))}</div>
      <div class="setting-row setting-row--stack"><div class="setting-row__label">${esc(t('team.notes'))}</div>
        <textarea class="team-input team-input--area" rows="2" data-tf="notes" placeholder="${esc(t('team.notesPh'))}" aria-label="${esc(t('team.notes'))}">${esc(c.orchestrator.notes)}</textarea></div>
    </div>` : ''}</div>`;
  return `
    <div class="setting-row__hint team-intro">${esc(t('team.intro'))}</div>
    ${starter}
    <div class="section-label">${esc(t('team.scope'))}</div>
    <div class="settings-group">
      <div class="setting-row setting-row--stack">${teamSeg('scope', [['project', t('team.scopeProject')], ['user', t('team.scopeUser')]], T.scope, t('team.scope'))}</div>
      ${folderRow}
    </div>
    <div class="section-label">${esc(t('team.mode'))}</div>
    <div class="team-modes" role="radiogroup" aria-label="${esc(t('team.mode'))}">${modeRows}</div>
    ${adv}
    <div class="section-label team-label"><span>${esc(t('team.agents'))}</span>
      <span class="team-label__btns"><button class="btn btn--ghost btn--sm" data-ta="tpl-open" data-v="agent">${esc(t('team.fromTemplate'))}</button>
      <button class="btn btn--secondary btn--sm" data-ta="add-agent">+ ${esc(t('team.addAgent'))}</button></span></div>
    ${tplMenu('agent', tplAgents)}
    <div class="settings-group team-list">${agentRows || `<div class="team-empty">${esc(t('team.noAgents'))}</div>`}</div>
    <div class="section-label team-label"><span>${esc(t('team.skills'))}</span>
      <span class="team-label__btns"><button class="btn btn--ghost btn--sm" data-ta="tpl-open" data-v="skill">${esc(t('team.fromTemplate'))}</button>
      <button class="btn btn--secondary btn--sm" data-ta="add-skill">+ ${esc(t('team.addSkill'))}</button></span></div>
    ${tplMenu('skill', tplSkills)}
    <div class="settings-group team-list">${skillRows || `<div class="team-empty">${esc(t('team.noSkills'))}</div>`}</div>
    <div class="setting-row__hint team-foot">${esc(t('team.hint'))}</div>`;
}

function teamAgent(T) {
  const a = T.cfg.agents[T.idx];
  const tools = Array.isArray(a.tools) ? 'custom' : a.tools;
  const skills = T.cfg.skills.length
    ? T.cfg.skills.map((s) => `<label class="team-check"><input type="checkbox" data-tf="a-skill" value="${esc(s.name)}" ${a.skills.includes(s.name) ? 'checked' : ''}><span><b>${esc(s.name)}</b> ${esc(s.description)}</span></label>`).join('')
    : `<div class="team-empty">${esc(t('team.noSkillsYet'))}</div>`;
  return `
    <div class="team-field"><label for="tf-a-name">${esc(t('team.name'))}</label><input class="team-input" data-tf="a-name" id="tf-a-name" value="${esc(a.name)}" maxlength="40" spellcheck="false" autocapitalize="off"><div class="setting-row__hint">${esc(t('team.nameHint'))}</div></div>
    <div class="team-field"><label for="tf-a-desc">${esc(t('team.description'))}</label><textarea class="team-input team-input--area" rows="2" data-tf="a-desc" id="tf-a-desc">${esc(a.description)}</textarea></div>
    <div class="team-row2">
      <div class="team-field"><label>${esc(t('team.agentModel'))}</label>${teamSelect('a-model', a.model, TEAM_MODELS.map((m) => [m, teamModelLabel(m)]), t('team.agentModel'))}</div>
      <div class="team-field"><label>${esc(t('team.tools'))}</label>${teamSelect('a-tools', tools, [['all', t('team.toolsAll')], ['readonly', t('team.toolsReadonly')], ...(tools === 'custom' ? [['custom', a.tools.join(', ')]] : [])], t('team.tools'))}</div>
    </div>
    <div class="team-field"><label>${esc(t('team.skills'))}</label>${skills}</div>
    <div class="team-field"><label for="tf-a-prompt">${esc(t('team.prompt'))}</label><textarea class="team-input team-input--area" rows="7" data-tf="a-prompt" id="tf-a-prompt">${esc(a.prompt)}</textarea></div>
    <div class="team-actions"><button class="btn btn--primary btn--sm" data-ta="back">${esc(t('team.done'))}</button>
      <button class="btn btn--ghost btn--sm team-danger" data-ta="del-agent">${esc(T.delArm === 'del-agent' ? t('team.deleteConfirm', { name: a.name }) : t('team.deleteAgent'))}</button></div>`;
}

function teamSkill(T) {
  const s = T.cfg.skills[T.idx];
  const usedBy = T.cfg.agents.filter((x) => x.skills.includes(s.name)).length;
  return `
    <div class="team-field"><label for="tf-s-name">${esc(t('team.name'))}</label><input class="team-input" data-tf="s-name" id="tf-s-name" value="${esc(s.name)}" maxlength="40" spellcheck="false" autocapitalize="off"><div class="setting-row__hint">${esc(t('team.nameHint'))}</div></div>
    <div class="team-field"><label for="tf-s-desc">${esc(t('team.skillDesc'))}</label><textarea class="team-input team-input--area" rows="2" data-tf="s-desc" id="tf-s-desc">${esc(s.description)}</textarea></div>
    <div class="team-field"><label for="tf-s-body">${esc(t('team.body'))}</label><textarea class="team-input team-input--area" rows="10" data-tf="s-body" id="tf-s-body">${esc(s.body)}</textarea></div>
    <div class="team-actions"><button class="btn btn--primary btn--sm" data-ta="back">${esc(t('team.done'))}</button>
      <button class="btn btn--ghost btn--sm team-danger" data-ta="del-skill">${esc(T.delArm === 'del-skill' ? t('team.deleteConfirm', { name: s.name }) : t('team.deleteSkill'))}</button></div>${usedBy ? `<div class="setting-row__hint">${esc(t('team.skillUsedBy', { n: usedBy }))}</div>` : ''}`;
}

function teamFooter(T) {
  const r = T.result;
  let msg = '';
  if (T.errors.length) msg = `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${[...new Set(T.errors.map(teamErrorText))].map(esc).join('<br>')}</span></div>`;
  else if (r && r.ok) {
    const md = { created: 'team.mdCreated', updated: 'team.mdUpdated', unchanged: 'team.mdUnchanged', removed: 'team.mdRemoved' }[r.instructions];
    msg = `<div class="team-saved">${icon('i-check', 'icon icon--sm')}<span>${esc(t('team.saved', { md: t(md) }))}</span></div>`
      + (r.skipped.length ? `<div class="inline-error">${icon('i-alert', 'icon icon--sm')}<span>${esc(t('team.skipped', { names: r.skipped.map((x) => x.name).join(', ') }))}</span></div>` : '');
  } else if (T.dirty) msg = `<div class="setting-row__hint">${esc(t('team.unsaved'))}</div>`;
  const where = T.scope === 'user' ? t('team.saveUser') : t('team.saveProject');
  return `${msg}<button class="btn btn--primary" data-ta="save" ${T.busy || (T.scope === 'project' && !T.dir) ? 'disabled' : ''}>${esc(T.busy ? t('team.saving') : where)}</button>`;
}

function renderTeam() {
  const body = $('team-body'), foot = $('team-foot'), nav = $('team-nav');
  const T = teamState();
  if (!T.loaded) { teamEnsureLoaded(); setHTML(body, `<div class="team-empty">${esc(t(T.loadError ? 'team.err.generic' : 'team.loading'))}</div>`); foot.hidden = true; nav.hidden = true; return; }
  if (!T.cfg) { setHTML(body, `<div class="team-empty">${esc(t('team.err.noFolder'))}</div>`); foot.hidden = true; nav.hidden = true; return; }
  const a = document.activeElement;
  if (body.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && !T.forceRender) return;   // не мешаем вводу
  T.forceRender = false;
  body.classList.add('panel__body--dense');
  nav.hidden = T.screen === 'main';
  foot.hidden = T.screen !== 'main';
  if (T.screen === 'agent') setHTML(body, teamAgent(T));
  else if (T.screen === 'skill') setHTML(body, teamSkill(T));
  else setHTML(body, teamMain(T));
  if (T.screen === 'main') setHTML(foot, teamFooter(T));
  else setHTML(nav, `<button class="btn btn--ghost btn--sm" data-ta="back">‹ ${esc(t('team.back'))}</button><b>${esc(t(T.screen === 'agent' ? 'team.editAgent' : 'team.editSkill'))}</b>`);
}

// ---------- действия ----------

function teamTouch(T) { T.dirty = true; T.result = null; T.errors = []; updateHold(); }
function teamRedraw(T) { T.forceRender = true; render(); }

function teamUniqueName(list, base) {
  let n = base, i = 2;
  while (list.some((x) => x.name === n)) n = `${base}-${i++}`;
  return n;
}

// Добавляет агента из шаблона вместе с его навыками, чтобы ссылки не повисли.
function teamAddPresetAgent(T, p) {
  if (T.cfg.agents.some((a) => a.name === p.name)) return;
  for (const sn of p.skills) {
    const sp = T.presets.skills.find((s) => s.name === sn);
    if (sp && !T.cfg.skills.some((s) => s.name === sn)) T.cfg.skills.push({ name: sp.name, description: sp.description, body: sp.body });
  }
  T.cfg.agents.push({ name: p.name, description: p.description, model: p.model, tools: p.tools, skills: [...p.skills], prompt: p.prompt });
}

async function teamSave() {
  const T = teamState();
  T.busy = true; T.result = null; T.errors = []; teamRedraw(T);
  try {
    const r = await widget.teamApply(T.cfg, { scope: T.scope, dir: T.dir });
    if (r.ok) { T.result = r; T.dirty = false; T.exists = true; updateHold(); } else T.errors = r.errors || [{ code: 'generic' }];
  } catch (e) { T.errors = [{ code: 'generic' }]; }
  T.busy = false; teamRedraw(T);
}

async function teamAction(el) {
  const T = teamState();
  const act = el.dataset.ta, v = el.dataset.v, i = Number(el.dataset.i);
  switch (act) {
    case 'scope': T.scope = v; T.loaded = false; return teamEnsureLoaded();
    case 'browse': { const d = await widget.pickFolder(); if (d) { T.dir = d; T.loaded = false; teamEnsureLoaded(); } return; }
    case 'mode': T.cfg.orchestrator.mode = v; teamTouch(T); return teamRedraw(T);
    case 'tpl-open': T.tpl = T.tpl === v ? null : v; return teamRedraw(T);
    case 'tpl-agent': case 'tpl-skill': {
      const kind = act === 'tpl-agent' ? 'agent' : 'skill';
      const list = (kind === 'agent' ? T.presets.agents : T.presets.skills).filter((p) => !(kind === 'agent' ? T.cfg.agents : T.cfg.skills).some((x) => x.name === p.name));
      const p = list[i]; if (!p) return;
      if (kind === 'agent') {
        teamAddPresetAgent(T, p);
      } else T.cfg.skills.push({ name: p.name, description: p.description, body: p.body });
      T.tpl = null; teamTouch(T); return teamRedraw(T);
    }
    case 'starter': {
      for (const p of T.presets.agents.filter((x) => T.presets.starter.includes(x.key))) teamAddPresetAgent(T, p);
      teamTouch(T); return teamRedraw(T);
    }
    case 'add-agent': T.cfg.agents.push({ name: teamUniqueName(T.cfg.agents, 'agent'), description: '', model: 'inherit', tools: 'all', skills: [], prompt: '' }); T.idx = T.cfg.agents.length - 1; T.screen = 'agent'; teamTouch(T); return teamRedraw(T);
    case 'add-skill': T.cfg.skills.push({ name: teamUniqueName(T.cfg.skills, 'skill'), description: '', body: '' }); T.idx = T.cfg.skills.length - 1; T.screen = 'skill'; teamTouch(T); return teamRedraw(T);
    case 'edit-agent': T.idx = i; T.screen = 'agent'; return teamRedraw(T);
    case 'edit-skill': T.idx = i; T.screen = 'skill'; return teamRedraw(T);
    case 'back': T.screen = 'main'; T.idx = -1; T.delArm = null; clearTimeout(T.delTimer); return teamRedraw(T);
    case 'del-agent': case 'del-skill': {
      if (T.delArm !== act) {   // первый клик только просит подтверждения и сам сбрасывается через 4 с
        T.delArm = act; clearTimeout(T.delTimer);
        T.delTimer = setTimeout(() => { T.delArm = null; teamRedraw(T); }, 4000);
        return teamRedraw(T);
      }
      clearTimeout(T.delTimer); T.delArm = null;
      if (act === 'del-agent') { T.cfg.agents.splice(T.idx, 1); T.screen = 'main'; teamTouch(T); return teamRedraw(T); }
      const [gone] = T.cfg.skills.splice(T.idx, 1);
      for (const a of T.cfg.agents) a.skills = a.skills.filter((s) => s !== gone.name);   // не оставляем висячих ссылок
      T.screen = 'main'; teamTouch(T); return teamRedraw(T);
    }
    case 'adv': T.advOpen = !T.advOpen; return teamRedraw(T);
    case 'save': return teamSave();
    default:
  }
}

function teamField(el) {
  const T = teamState();
  const a = T.cfg && T.cfg.agents[T.idx], s = T.cfg && T.cfg.skills[T.idx];
  const f = el.dataset.tf;
  switch (f) {
    case 'notes': T.cfg.orchestrator.notes = el.value; break;
    case 'orch-model': T.cfg.orchestrator.model = el.value; break;
    case 'dir': T.dir = el.value || null; T.loaded = false; teamEnsureLoaded(); return;
    case 'a-name': if (a) a.name = el.value.trim(); break;
    case 'a-desc': if (a) a.description = el.value; break;
    case 'a-prompt': if (a) a.prompt = el.value; break;
    case 'a-model': if (a) a.model = el.value; break;
    case 'a-tools': if (a && el.value !== 'custom') a.tools = el.value; break;
    case 'a-skill': if (a) a.skills = el.checked ? [...new Set([...a.skills, el.value])] : a.skills.filter((x) => x !== el.value); break;
    case 's-name': if (s) { const old = s.name; s.name = el.value.trim(); for (const ag of T.cfg.agents) ag.skills = ag.skills.map((x) => (x === old ? s.name : x)); } break;   // переименование тянет ссылки за собой
    case 's-desc': if (s) s.description = el.value; break;
    case 's-body': if (s) s.body = el.value; break;
    default: return;
  }
  teamTouch(T);
  if (el.tagName === 'SELECT') teamRedraw(T);
  else { const foot = $('team-foot'); if (!foot.hidden) setHTML(foot, teamFooter(T)); }
}

function initTeam() {
  const body = $('team-body');
  body.addEventListener('click', (e) => { const el = e.target.closest('[data-ta]'); if (el) teamAction(el); });
  $('team-nav').addEventListener('click', (e) => { const el = e.target.closest('[data-ta]'); if (el) teamAction(el); });
  $('team-foot').addEventListener('click', (e) => { const el = e.target.closest('[data-ta]'); if (el) teamAction(el); });
  body.addEventListener('input', (e) => { if (e.target.dataset.tf && e.target.tagName !== 'SELECT') teamField(e.target); });
  body.addEventListener('change', (e) => { if (e.target.dataset.tf && (e.target.tagName === 'SELECT' || e.target.type === 'checkbox')) teamField(e.target); });
}
