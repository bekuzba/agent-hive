'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const hooks = require('../src/main/hooks-installer');
const { tmpClaude } = require('./helpers');

const FOREIGN = {
  model: 'opus',
  permissions: { allow: ['Bash(npm test)'] },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo foreign-pre' }] }],
    Stop: [{ hooks: [{ type: 'command', command: '/usr/local/bin/notify-done', timeout: 10 }] }],
  },
  statusLine: { type: 'command', command: 'echo hi' },
};

function write(p, text) { fs.mkdirSync(path.dirname(p.settings), { recursive: true }); fs.writeFileSync(p.settings, text); }
const read = (p) => fs.readFileSync(p.settings, 'utf8');

test('чужие хуки: install → uninstall = исходный файл байт в байт', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const original = JSON.stringify(FOREIGN, null, 2) + '\n';
  write(p, original);
  hooks.install(p);
  const installed = JSON.parse(read(p));
  // чужие записи на месте
  assert.equal(installed.model, 'opus');
  assert.deepEqual(installed.hooks.PreToolUse[0], FOREIGN.hooks.PreToolUse[0]);
  assert.deepEqual(installed.hooks.Stop[0], FOREIGN.hooks.Stop[0]);
  // наши записи на все 9 событий
  for (const ev of hooks.ALL_HOOKS) {
    assert.ok(installed.hooks[ev].some((g) => g.hooks.some(hooks.isOurHook)), ev);
  }
  assert.equal(hooks.status(p).status, 'installed');
  hooks.uninstall(p);
  assert.equal(read(p), original);
  assert.equal(hooks.status(p).status, 'none');
});

test('форматирование сохраняется: 4 пробела, без финального перевода строки', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const original = JSON.stringify(FOREIGN, null, 4);
  write(p, original);
  hooks.install(p);
  assert.match(read(p), /\n {4}"model"/);
  hooks.uninstall(p);
  assert.equal(read(p), original);
});

test('файла нет → install → uninstall → файла снова нет', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  assert.equal(fs.existsSync(p.settings), false);
  hooks.install(p);
  assert.equal(fs.existsSync(p.settings), true);
  assert.equal(hooks.status(p).status, 'installed');
  hooks.uninstall(p);
  assert.equal(fs.existsSync(p.settings), false);
});

test('пустой объект и пустой hooks: {} возвращаются как были', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  for (const original of ['{}\n', '{\n  "hooks": {}\n}\n', '{\n  "hooks": {\n    "Stop": []\n  }\n}\n']) {
    write(p, original);
    hooks.install(p);
    hooks.uninstall(p);
    assert.equal(read(p), original);
  }
});

test('двойной install не дублирует записи', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  write(p, JSON.stringify(FOREIGN, null, 2) + '\n');
  hooks.install(p);
  const once = read(p);
  hooks.install(p);
  assert.equal(read(p), once);
  const data = JSON.parse(once);
  for (const ev of hooks.ALL_HOOKS) {
    const ours = data.hooks[ev].flatMap((g) => g.hooks).filter(hooks.isOurHook);
    assert.equal(ours.length, 1, ev);
  }
  hooks.uninstall(p);
  assert.deepEqual(JSON.parse(read(p)), FOREIGN);
});

test('битый JSON: файл не меняется, ошибка возвращается', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const broken = '{ "model": "opus", ';
  write(p, broken);
  assert.throws(() => hooks.install(p), (e) => e.code === 'EBADJSON');
  assert.equal(read(p), broken);
  assert.throws(() => hooks.uninstall(p), (e) => e.code === 'EBADJSON');
  assert.equal(read(p), broken);
  assert.equal(hooks.status(p).status, 'error');
});

test('резервная копия создаётся ровно один раз перед первой записью', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const original = JSON.stringify(FOREIGN, null, 2) + '\n';
  write(p, original);
  hooks.install(p);
  hooks.uninstall(p);
  hooks.install(p);
  const backups = fs.readdirSync(p.widget).filter((f) => f.startsWith('settings.backup-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(p.widget, backups[0]), 'utf8'), original);
});

test('uninstall оставляет чужие хуки в группе, где есть и наш', () => {
  const cmds = hooks.buildCommands();
  const mixed = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other' }, { type: 'command', command: cmds.event }] }] } };
  const out = hooks.removeOurHooks(mixed);
  assert.deepEqual(out, { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other' }] }] } });
});

test('частичная установка распознаётся', () => {
  const cmds = hooks.buildCommands();
  const s = hooks.addOurHooks({}, cmds);
  delete s.hooks.Stop;
  assert.equal(hooks.hooksStatusOf(s, cmds), 'partial');
  assert.equal(hooks.hooksStatusOf({}, cmds), 'none');
});

test('формат записей: matcher только у инструментальных событий, таймауты', () => {
  const cmds = hooks.buildCommands();
  const s = hooks.addOurHooks({}, cmds);
  assert.equal(s.hooks.PreToolUse[0].matcher, '*');
  assert.equal(s.hooks.PermissionRequest[0].matcher, '*');
  assert.equal('matcher' in s.hooks.Stop[0], false);
  assert.equal(s.hooks.PermissionRequest[0].hooks[0].timeout, hooks.PERMISSION_TIMEOUT_S);
  assert.equal(s.hooks.Stop[0].hooks[0].timeout, hooks.EVENT_TIMEOUT_S);
  assert.match(s.hooks.Stop[0].hooks[0].command, /\|\| true$/);
  assert.match(s.hooks.PermissionRequest[0].hooks[0].command, /\|\| true$/);
});

test('путь в команде: Windows-путь с обратными слэшами и пробелами', () => {
  assert.equal(hooks.shellPath('C:\\Users\\Ivan Petrov\\.claude\\widget\\claude-widget-event.curlrc'),
    '"C:/Users/Ivan Petrov/.claude/widget/claude-widget-event.curlrc"');
  assert.equal(hooks.shellPath('/Users/a$b/x"y'), '"/Users/a\\$b/x\\"y"');
});
