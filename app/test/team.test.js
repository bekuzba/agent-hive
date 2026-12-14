'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const team = require('../src/main/team');
const { presets } = require('../src/main/team-presets');

function proj() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-team-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const has = (...p) => fs.existsSync(path.join(...p));

function sample() {
  const pr = presets('en');
  return {
    orchestrator: { mode: 'pipeline', model: 'opus', notes: 'Answer in Russian.' },
    skills: pr.skills,
    agents: ['planner', 'designer', 'executor'].map((k) => { const { key, ...a } = pr.agents.find((x) => x.key === k); return a; }),
  };
}

test('normalize: чистит мусор, подставляет значения по умолчанию', () => {
  const { config, errors } = team.normalize({ orchestrator: { mode: 'zzz', model: 'gpt' }, agents: [], provider: 'claude' });
  assert.deepEqual(errors, []);
  assert.equal(config.orchestrator.mode, 'delegate');
  assert.equal(config.orchestrator.model, 'inherit');
});

test('normalize: имена, дубликаты, пустые поля, неизвестный навык', () => {
  const { errors } = team.normalize({
    skills: [{ name: 'a', description: 'd', body: 'b' }, { name: 'a', description: 'd', body: 'b' }],
    agents: [
      { name: '../evil', description: 'd', prompt: 'p' },
      { name: 'ok', description: '', prompt: '' },
      { name: 'x', description: 'd', prompt: 'p', skills: ['nope'] },
    ],
  });
  const codes = errors.map((e) => `${e.field}:${e.code}`);
  assert.ok(codes.includes('skills[1].name:duplicate'));
  assert.ok(codes.includes('agents[0].name:name'));
  assert.ok(codes.includes('agents[1].description:required'));
  assert.ok(codes.includes('agents[1].prompt:required'));
  assert.ok(codes.includes('agents[2].skills:unknownSkill'));
});

test('normalize: инструменты — только из белого списка, неизвестный провайдер отвергается', () => {
  const { config, errors } = team.normalize({ provider: 'codex', agents: [{ name: 'a', description: 'd', prompt: 'p', tools: ['Read', 'rm -rf', 'Bash'] }] });
  assert.deepEqual(config.agents[0].tools, ['Read', 'Bash']);
  assert.equal(config.provider, 'claude');
  assert.ok(errors.some((e) => e.code === 'provider'));
});

test('apply: пишет агентов, навыки, блок CLAUDE.md и конфиг', () => {
  const { dir, cleanup } = proj();
  try {
    const r = team.apply(sample(), { scope: 'project', dir });
    assert.equal(r.ok, true);
    assert.equal(r.instructions, 'created');
    const mgr = read(dir, '.claude', 'agents', 'planner.md');
    assert.match(mgr, /^---\nname: planner\ndescription: ".+"\ntools: Read, Grep, Glob\nskills:\n {2}- task-breakdown\n(?: {2}- .+\n)*---\n<!-- hive:managed -->/);
    assert.ok(!/^model:/m.test(mgr), 'inherit не пишем');
    assert.match(read(dir, '.claude', 'agents', 'executor.md'), /^model: sonnet$/m);
    assert.ok(!/^tools:/m.test(read(dir, '.claude', 'agents', 'executor.md')), 'all = без поля tools');
    assert.match(read(dir, '.claude', 'skills', 'test-first', 'SKILL.md'), /^name: test-first$/m);
    const md = read(dir, 'CLAUDE.md');
    assert.match(md, /hive:team:start/);
    assert.match(md, /1\. \*\*planner\*\*/);
    assert.match(md, /Answer in Russian\./);
    assert.match(md, /Recommended main-session model: opus/);
    assert.equal(JSON.parse(read(dir, '.claude', 'hive-team.json')).orchestrator.mode, 'pipeline');
  } finally { cleanup(); }
});

test('apply: CLAUDE.md — чужой текст сохраняется, блок заменяется, а не дублируется', () => {
  const { dir, cleanup } = proj();
  try {
    const mine = '# My project\n\nRules here.\n';
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), mine);
    team.apply(sample(), { scope: 'project', dir });
    const c2 = { ...sample(), orchestrator: { mode: 'delegate', model: 'inherit', notes: '' } };
    const r = team.apply(c2, { scope: 'project', dir });
    assert.equal(r.instructions, 'updated');
    const md = read(dir, 'CLAUDE.md');
    assert.ok(md.startsWith(mine));
    assert.equal(md.split('hive:team:start').length, 2);
    assert.match(md, /- \*\*planner\*\*/);
    // повторное применение без изменений — файл не меняется
    assert.equal(team.apply(c2, { scope: 'project', dir }).instructions, 'unchanged');
  } finally { cleanup(); }
});

test('apply: пустая команда убирает блок и оставляет остальное', () => {
  const { dir, cleanup } = proj();
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Keep me\n');
    team.apply(sample(), { scope: 'project', dir });
    team.apply({ agents: [], skills: [] }, { scope: 'project', dir });
    assert.equal(read(dir, 'CLAUDE.md'), '# Keep me\n');
  } finally { cleanup(); }
});

test('apply: чужие файлы агентов не перезаписываются и не удаляются', () => {
  const { dir, cleanup } = proj();
  try {
    const f = path.join(dir, '.claude', 'agents', 'planner.md');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '---\nname: planner\n---\nMy own agent\n');
    const own = path.join(dir, '.claude', 'agents', 'mine.md');
    fs.writeFileSync(own, 'mine');
    const r = team.apply(sample(), { scope: 'project', dir });
    assert.equal(r.skipped.length, 1);
    assert.equal(r.skipped[0].name, 'planner');
    assert.match(read(f), /My own agent/);
    team.apply({ agents: [], skills: [] }, { scope: 'project', dir });
    assert.ok(fs.existsSync(own), 'чужой файл цел после очистки команды');
    assert.match(read(f), /My own agent/);
  } finally { cleanup(); }
});

test('apply: удалённые в интерфейсе агент и навык стираются вместе с папкой навыка', () => {
  const { dir, cleanup } = proj();
  try {
    team.apply(sample(), { scope: 'project', dir });
    const c = sample();
    c.agents = c.agents.filter((a) => a.name !== 'executor');
    c.agents.forEach((a) => { a.skills = []; });
    c.skills = c.skills.filter((s) => s.name !== 'test-first');
    const r = team.apply(c, { scope: 'project', dir });
    assert.ok(!has(dir, '.claude', 'agents', 'executor.md'));
    assert.ok(!has(dir, '.claude', 'skills', 'test-first'));
    assert.ok(has(dir, '.claude', 'agents', 'planner.md'));
    assert.equal(r.removed.length, 2);
  } finally { cleanup(); }
});

test('apply: описание с двоеточиями, кавычками и переносами остаётся валидной строкой YAML', () => {
  const { dir, cleanup } = proj();
  try {
    team.apply({ agents: [{ name: 'a', description: 'Does: "x"\n# not a comment', prompt: 'p' }], skills: [] }, { scope: 'project', dir });
    const line = read(dir, '.claude', 'agents', 'a.md').split('\n').find((l) => l.startsWith('description: '));
    assert.equal(JSON.parse(line.slice('description: '.length)), 'Does: "x" # not a comment');
  } finally { cleanup(); }
});

test('apply: ошибки проверки ничего не пишут; папка обязана существовать', () => {
  const { dir, cleanup } = proj();
  try {
    const r = team.apply({ agents: [{ name: 'Bad Name', description: 'd', prompt: 'p' }] }, { scope: 'project', dir });
    assert.equal(r.ok, false);
    assert.ok(!has(dir, '.claude'));
    assert.equal(team.apply(sample(), { scope: 'project', dir: path.join(dir, 'nope') }).ok, false);
    assert.equal(team.apply(sample(), { scope: 'project', dir: 'relative/path' }).ok, false);
  } finally { cleanup(); }
});

test('scope user: пишет в каталог Claude (CLAUDE_WIDGET_CLAUDE_DIR), не в проект', () => {
  const { dir, cleanup } = proj();
  const prev = process.env.CLAUDE_WIDGET_CLAUDE_DIR;
  process.env.CLAUDE_WIDGET_CLAUDE_DIR = dir;
  try {
    const r = team.apply(sample(), { scope: 'user' });
    assert.equal(r.ok, true);
    assert.ok(has(dir, 'agents', 'planner.md'));
    assert.ok(has(dir, 'CLAUDE.md'));
    assert.ok(has(dir, 'hive-team.json'));
    assert.ok(!has(dir, 'settings.json'), 'settings.json не создаётся');
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_WIDGET_CLAUDE_DIR; else process.env.CLAUDE_WIDGET_CLAUDE_DIR = prev;
    cleanup();
  }
});

test('load: пустая папка — конфиг по умолчанию; после apply — сохранённый', () => {
  const { dir, cleanup } = proj();
  try {
    const a = team.load({ scope: 'project', dir });
    assert.equal(a.ok, true);
    assert.equal(a.exists, false);
    assert.deepEqual(a.config.agents, []);
    team.apply(sample(), { scope: 'project', dir });
    const b = team.load({ scope: 'project', dir });
    assert.equal(b.exists, true);
    assert.equal(b.config.agents.length, 3);
    assert.equal(b.config.orchestrator.mode, 'pipeline');
    assert.equal(team.load({ scope: 'project', dir: undefined }).ok, false);
  } finally { cleanup(); }
});

test('шаблоны: en и ru проходят проверку и согласованы по ключам', () => {
  for (const lang of ['en', 'ru']) {
    const pr = presets(lang);
    const { errors } = team.normalize({ skills: pr.skills, agents: pr.agents });
    assert.deepEqual(errors, [], lang);
    assert.equal(pr.modes.length, 4);
  }
  assert.deepEqual(presets('en').agents.map((a) => a.key), presets('ru').agents.map((a) => a.key));
});

test('провайдеры: реестр расширяем, у claude есть раскладка и модели', () => {
  const p = team.PROVIDERS.claude;
  assert.ok(p.models.includes('opus') && p.models.includes('inherit'));
  assert.equal(typeof p.renderAgent, 'function');
  assert.equal(typeof p.layout, 'function');
});

test('apply: CLAUDE.md, состоявший только из нашего блока, удаляется вместе с ним', () => {
  const { dir, cleanup } = proj();
  try {
    team.apply(sample(), { scope: 'project', dir });
    const r = team.apply({ agents: [], skills: [] }, { scope: 'project', dir });
    assert.equal(r.instructions, 'removed');
    assert.ok(!has(dir, 'CLAUDE.md'));
  } finally { cleanup(); }
});

test('шаблоны: 19 агентов, у каждого навыки из библиотеки, стартовый набор существует', () => {
  for (const lang of ['en', 'ru']) {
    const pr = presets(lang);
    assert.equal(pr.agents.length, 19);
    const skillNames = new Set(pr.skills.map((s) => s.name));
    for (const a of pr.agents) for (const s of a.skills) assert.ok(skillNames.has(s), `${a.key}: ${s}`);
    for (const k of pr.starter) assert.ok(pr.agents.some((a) => a.key === k), k);
    // каждый навык кем-то используется
    for (const s of skillNames) assert.ok(pr.agents.some((a) => a.skills.includes(s)), `unused ${s}`);
  }
});

test('шаблоны: все 19 агентов и 30 навыков записываются целиком', () => {
  const { dir, cleanup } = proj();
  try {
    const pr = presets('en');
    const r = team.apply({ skills: pr.skills, agents: pr.agents }, { scope: 'project', dir });
    assert.equal(r.ok, true);
    assert.equal(r.written.length, 49);
    assert.equal(r.skipped.length, 0);
  } finally { cleanup(); }
});
