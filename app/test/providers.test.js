'use strict';
const test = require('node:test');
const assert = require('node:assert');
const providers = require('../src/main/providers');

test('реестр: claude по умолчанию, неизвестный id даёт claude', () => {
  assert.strictEqual(providers.DEFAULT_ID, 'claude');
  assert.strictEqual(providers.get('nope').id, 'claude');
  assert.ok(providers.has('claude') && !providers.has('nope'));
});

test('адаптер claude: обязательные части интерфейса', () => {
  const p = providers.get('claude');
  for (const fn of [p.hooks.status, p.hooks.install, p.hooks.uninstall, p.permissionReply, p.sessions.discover, p.transcript.lastReply]) {
    assert.strictEqual(typeof fn, 'function');
  }
  assert.strictEqual(p.capabilities.permissionAnswer, true);
});

test('адаптер claude: ответ на разрешение в прежнем формате', () => {
  const body = JSON.parse(providers.get('claude').permissionReply('allow'));
  assert.deepStrictEqual(body.hookSpecificOutput.decision, { behavior: 'allow' });
});
