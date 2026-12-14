'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const providers = require('../src/main/providers');
const { paths } = require('../src/main/paths');

const codex = providers.get('codex');

function tmp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-codex-'));
  return { root, base: paths(path.join(root, 'claude')), home: path.join(root, 'codexhome') };
}

test('реестр знает codex', () => {
  assert.ok(providers.has('codex'));
  assert.strictEqual(codex.label, 'Codex CLI');
  assert.strictEqual(codex.capabilities.alwaysAllow, false);
});

test('install/uninstall: чужие хуки сохраняются, файла не было — удаляется', () => {
  const { base, home } = tmp();
  const file = path.join(home, 'hooks.json');
  assert.strictEqual(codex.hooks.status(base, home).status, 'none');
  assert.strictEqual(codex.hooks.install(base, home).status, 'installed');
  assert.strictEqual(codex.hooks.status(base, home).status, 'installed');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(data.hooks.PermissionRequest && data.hooks.Stop && !data.hooks.Notification);
  assert.match(data.hooks.Stop[0].hooks[0].command, /x-hive-provider: codex/);
  codex.hooks.uninstall(base, home);
  assert.strictEqual(fs.existsSync(file), false);
});

test('install: чужой хук остаётся после установки и удаления, есть резервная копия', () => {
  const { base, home } = tmp();
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, 'hooks.json');
  const mine = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo done' }] }] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  const r = codex.hooks.install(base, home);
  assert.ok(r.backup && fs.existsSync(r.backup) && r.needsTrust);
  codex.hooks.uninstall(base, home);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), mine);
});

test('битый hooks.json не трогаем', () => {
  const { base, home } = tmp();
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, 'hooks.json');
  fs.writeFileSync(file, '{oops');
  assert.throws(() => codex.hooks.install(base, home), /badjson/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{oops');
  assert.strictEqual(codex.hooks.status(base, home).status, 'error');
});

test('normalize: apply_patch становится Edit с путём файла', () => {
  const n = codex.normalize({ tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: hello.txt\n+hi\n*** End Patch' } });
  assert.strictEqual(n.tool_name, 'Edit');
  assert.strictEqual(n.tool_input.file_path, 'hello.txt');
  assert.strictEqual(n.provider, 'codex');
  assert.strictEqual(codex.normalize({ tool_name: 'Bash', tool_input: { command: 'ls' } }).tool_name, 'Bash');
});

test('ответ на разрешение: allow и deny в формате Claude', () => {
  assert.deepStrictEqual(JSON.parse(codex.permissionReply('allow')).hookSpecificOutput.decision, { behavior: 'allow' });
  assert.strictEqual(JSON.parse(codex.permissionReply('deny', 'no')).hookSpecificOutput.decision.behavior, 'deny');
});
