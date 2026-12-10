'use strict';
// «Команда»: агенты, навыки и режим оркестратора для Claude Code.
// Конфигурация хранится в <root>/hive-team.json, а Hive превращает её в настоящие файлы Claude Code:
//   <root>/agents/<name>.md           — субагенты (frontmatter: name, description, tools, model, skills)
//   <root>/skills/<name>/SKILL.md     — навыки
//   <CLAUDE.md>                       — управляемый блок с составом команды и режимом работы
// root = <проект>/.claude (scope 'project') или ~/.claude (scope 'user').
// settings.json не трогаем. Чужие файлы (без нашей метки) не перезаписываем и не удаляем.
//
// Провайдер — точка расширения под другие CLI (Codex, Gemini CLI…): каждый описывает раскладку
// файлов и формат агента. Сейчас реализован только 'claude'.
const fs = require('fs');
const path = require('path');
const { paths } = require('./paths');
const { readJson, writeAtomic } = require('./fsutil');
const { MODES, modeInstruction } = require('./team-presets');

const MARK = '<!-- hive:managed -->';
const BLOCK_START = '<!-- hive:team:start -->';
const BLOCK_END = '<!-- hive:team:end -->';
const NAME_RE = /^[a-z][a-z0-9-]{0,39}$/;
const TOOL_LIST = ['Read', 'Write', 'Edit', 'Bash', 'Grep', 'Glob', 'WebFetch', 'WebSearch'];
const READONLY_TOOLS = ['Read', 'Grep', 'Glob'];
const LIMITS = { agents: 20, skills: 30, description: 500, prompt: 8000, body: 20000, notes: 2000 };

const oneLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const q = (s) => JSON.stringify(oneLine(s));   // JSON-строка — корректный YAML в двойных кавычках

// ---------- провайдеры ----------

const PROVIDERS = {
  claude: {
    id: 'claude',
    label: 'Claude Code',
    models: ['inherit', 'opus', 'sonnet', 'haiku'],
    layout(scope, dir) {
      const root = scope === 'user' ? paths().claude : path.join(dir, '.claude');
      return {
        root,
        agentsDir: path.join(root, 'agents'),
        skillsDir: path.join(root, 'skills'),
        instructions: scope === 'user' ? path.join(root, 'CLAUDE.md') : path.join(dir, 'CLAUDE.md'),
        configFile: path.join(root, 'hive-team.json'),
      };
    },
    agentFile: (l, name) => path.join(l.agentsDir, `${name}.md`),
    skillFile: (l, name) => path.join(l.skillsDir, name, 'SKILL.md'),
    renderAgent(a) {
      const fm = ['---', `name: ${a.name}`, `description: ${q(a.description)}`];
      const tools = toolsOf(a);
      if (tools) fm.push(`tools: ${tools.join(', ')}`);
      if (a.model && a.model !== 'inherit') fm.push(`model: ${a.model}`);
      if (a.skills.length) fm.push('skills:', ...a.skills.map((s) => `  - ${s}`));
      fm.push('---', MARK, '', a.prompt.trim(), '');
      return fm.join('\n');
    },
    renderSkill(s) {
      return ['---', `name: ${s.name}`, `description: ${q(s.description)}`, '---', MARK, '', s.body.trim(), ''].join('\n');
    },
  },
};

function toolsOf(a) {
  if (a.tools === 'all') return null;
  if (a.tools === 'readonly') return READONLY_TOOLS;
  return a.tools;
}

// ---------- нормализация и проверка ----------

function defaultConfig() {
  return { version: 1, provider: 'claude', lang: 'en', orchestrator: { mode: 'delegate', model: 'inherit', notes: '' }, agents: [], skills: [] };
}

// Приводит произвольный объект к допустимой форме; ошибки собирает списком, не бросает.
function normalize(input) {
  const errors = [];
  const raw = input && typeof input === 'object' ? input : {};
  const cfg = defaultConfig();
  const err = (field, code, extra) => errors.push({ field, code, ...extra });

  cfg.provider = PROVIDERS[raw.provider] ? raw.provider : 'claude';
  if (raw.provider && !PROVIDERS[raw.provider]) err('provider', 'provider');
  const provider = PROVIDERS[cfg.provider];
  cfg.lang = raw.lang === 'ru' ? 'ru' : 'en';

  const o = raw.orchestrator || {};
  cfg.orchestrator.mode = MODES.includes(o.mode) ? o.mode : 'delegate';
  cfg.orchestrator.model = provider.models.includes(o.model) ? o.model : 'inherit';
  cfg.orchestrator.notes = String(o.notes || '').slice(0, LIMITS.notes).trim();

  const skills = (Array.isArray(raw.skills) ? raw.skills : []).slice(0, LIMITS.skills);
  const seenS = new Set();
  skills.forEach((s, i) => {
    const name = String((s && s.name) || '').trim();
    const f = `skills[${i}]`;
    if (!NAME_RE.test(name)) err(`${f}.name`, 'name');
    else if (seenS.has(name)) err(`${f}.name`, 'duplicate', { name });
    seenS.add(name);
    const description = oneLine(s && s.description).slice(0, LIMITS.description);
    const body = String((s && s.body) || '').slice(0, LIMITS.body);
    if (!description) err(`${f}.description`, 'required');
    if (!body.trim()) err(`${f}.body`, 'required');
    cfg.skills.push({ name, description, body });
  });

  const agents = (Array.isArray(raw.agents) ? raw.agents : []).slice(0, LIMITS.agents);
  const seenA = new Set();
  agents.forEach((a, i) => {
    const name = String((a && a.name) || '').trim();
    const f = `agents[${i}]`;
    if (!NAME_RE.test(name)) err(`${f}.name`, 'name');
    else if (seenA.has(name)) err(`${f}.name`, 'duplicate', { name });
    seenA.add(name);
    const description = oneLine(a && a.description).slice(0, LIMITS.description);
    const prompt = String((a && a.prompt) || '').slice(0, LIMITS.prompt);
    if (!description) err(`${f}.description`, 'required');
    if (!prompt.trim()) err(`${f}.prompt`, 'required');
    const model = provider.models.includes(a && a.model) ? a.model : 'inherit';
    let tools = a && a.tools;
    if (tools !== 'all' && tools !== 'readonly') {
      tools = Array.isArray(tools) ? [...new Set(tools.filter((x) => TOOL_LIST.includes(x)))] : 'all';
      if (!tools.length) tools = 'all';
    }
    const sk = [...new Set((Array.isArray(a && a.skills) ? a.skills : []).map(String))];
    for (const s of sk) if (!seenS.has(s)) err(`${f}.skills`, 'unknownSkill', { name: s });
    cfg.agents.push({ name, description, model, tools, skills: sk, prompt });
  });
  return { config: cfg, errors };
}

// ---------- генерация блока CLAUDE.md ----------

function renderBlock(cfg) {
  const ru = cfg.lang === 'ru';
  const lines = [BLOCK_START, ru ? '## Команда агентов (управляется Hive)' : '## Agent team (managed by Hive)', ''];
  lines.push(modeInstruction(cfg.orchestrator.mode, cfg.lang));
  if (cfg.orchestrator.notes) lines.push('', cfg.orchestrator.notes);
  if (cfg.orchestrator.model !== 'inherit') {
    lines.push('', ru ? `Рекомендуемая модель основной сессии: ${cfg.orchestrator.model}.` : `Recommended main-session model: ${cfg.orchestrator.model}.`);
  }
  if (cfg.agents.length) {
    lines.push('', ru ? '### Агенты' : '### Agents');
    cfg.agents.forEach((a, i) => {
      const num = cfg.orchestrator.mode === 'pipeline' ? `${i + 1}. ` : '- ';
      lines.push(`${num}**${a.name}**: ${a.description}${a.skills.length ? ` (${ru ? 'навыки' : 'skills'}: ${a.skills.join(', ')})` : ''}`);
    });
  }
  lines.push(BLOCK_END);
  return lines.join('\n');
}

const BLOCK_RE = new RegExp(`${BLOCK_START}[\\s\\S]*?${BLOCK_END}\\n?`);

// Вставляет/заменяет/удаляет управляемый блок, остальной текст сохраняет как есть.
function mergeBlock(existing, block) {
  const has = BLOCK_RE.test(existing);
  if (block == null) {
    if (!has) return existing;
    const rest = existing.replace(BLOCK_RE, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
    return rest.trim() ? `${rest.replace(/\s*$/, '')}\n` : '';
  }
  if (has) return existing.replace(BLOCK_RE, () => `${block}\n`);
  if (!existing.trim()) return `${block}\n`;
  return `${existing.replace(/\s*$/, '')}\n\n${block}\n`;
}

// ---------- файлы ----------

function checkTarget(scope, dir) {
  if (scope === 'user') return null;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return 'noFolder';
  try { if (!fs.statSync(dir).isDirectory()) return 'noFolder'; } catch { return 'noFolder'; }
  return null;
}

const isManaged = (file) => { try { return fs.readFileSync(file, 'utf8').includes(MARK); } catch { return false; } };
const exists = (file) => { try { fs.accessSync(file); return true; } catch { return false; } };

function load({ scope = 'project', dir, provider = 'claude' } = {}) {
  const bad = checkTarget(scope, dir);
  if (bad) return { ok: false, error: bad };
  const p = PROVIDERS[provider] || PROVIDERS.claude;
  const l = p.layout(scope, dir);
  const saved = readJson(l.configFile, null);
  const { config } = normalize(saved || defaultConfig());
  return { ok: true, exists: !!saved, config, files: { root: l.root, instructions: l.instructions } };
}

// Строит план записи без касания диска: что будет создано, изменено, пропущено как чужое.
function plan(config, { scope = 'project', dir } = {}) {
  const { config: cfg, errors } = normalize(config);
  if (errors.length) return { ok: false, errors };
  const bad = checkTarget(scope, dir);
  if (bad) return { ok: false, errors: [{ field: 'dir', code: bad }] };
  const p = PROVIDERS[cfg.provider];
  const l = p.layout(scope, dir);
  const out = { ok: true, config: cfg, layout: l, write: [], skip: [], remove: [] };

  const put = (file, text, kind, name) => {
    if (exists(file) && !isManaged(file)) { out.skip.push({ file, kind, name, reason: 'foreign' }); return; }
    out.write.push({ file, text, kind, name });
  };
  for (const s of cfg.skills) put(p.skillFile(l, s.name), p.renderSkill(s), 'skill', s.name);
  for (const a of cfg.agents) put(p.agentFile(l, a.name), p.renderAgent(a), 'agent', a.name);

  // Удалённые в интерфейсе агенты/навыки: убираем только свои (с меткой) файлы.
  const keepA = new Set(cfg.agents.map((a) => `${a.name}.md`));
  try {
    for (const f of fs.readdirSync(l.agentsDir)) {
      const file = path.join(l.agentsDir, f);
      if (f.endsWith('.md') && !keepA.has(f) && isManaged(file)) out.remove.push({ file, kind: 'agent', name: f.slice(0, -3) });
    }
  } catch {}
  const keepS = new Set(cfg.skills.map((s) => s.name));
  try {
    for (const d of fs.readdirSync(l.skillsDir)) {
      const file = path.join(l.skillsDir, d, 'SKILL.md');
      if (!keepS.has(d) && isManaged(file)) out.remove.push({ file, kind: 'skill', name: d, dir: path.join(l.skillsDir, d) });
    }
  } catch {}
  return out;
}

function apply(config, opts = {}) {
  const pl = plan(config, opts);
  if (!pl.ok) return pl;
  const { layout: l, config: cfg } = pl;
  const written = [], removed = [];
  for (const w of pl.write) { writeAtomic(w.file, w.text); written.push({ file: w.file, kind: w.kind, name: w.name }); }
  for (const r of pl.remove) {
    try { fs.unlinkSync(r.file); removed.push(r); } catch {}
    if (r.dir) { try { fs.rmdirSync(r.dir); } catch {} }   // только если папка опустела
  }
  // CLAUDE.md: блок есть, если в команде что-то задано.
  const wantBlock = cfg.agents.length > 0 || cfg.orchestrator.mode !== 'delegate' || !!cfg.orchestrator.notes;
  let before = '';
  try { before = fs.readFileSync(l.instructions, 'utf8'); } catch {}
  const after = mergeBlock(before, wantBlock ? renderBlock(cfg) : null);
  let instructions = 'unchanged';
  if (after !== before) {
    if (!after.trim()) {
      if (before) { try { fs.unlinkSync(l.instructions); instructions = 'removed'; } catch {} }   // файл состоял только из нашего блока
    } else {
      writeAtomic(l.instructions, after);
      instructions = before ? 'updated' : 'created';
    }
  }
  writeAtomic(l.configFile, JSON.stringify(cfg, null, 2) + '\n');
  return { ok: true, written, removed, skipped: pl.skip, instructions, instructionsFile: l.instructions, configFile: l.configFile };
}

module.exports = {
  PROVIDERS, NAME_RE, TOOL_LIST, MARK, BLOCK_START, BLOCK_END,
  defaultConfig, normalize, renderBlock, mergeBlock, load, plan, apply,
};
