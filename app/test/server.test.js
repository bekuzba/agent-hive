'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { execFile } = require('child_process');
const { HookServer, decisionBody } = require('../src/main/server');
const config = require('../src/main/config');
const hooks = require('../src/main/hooks-installer');
const { tmpClaude } = require('./helpers');

const TOKEN = 'a'.repeat(48);

function post(port, path, body, { token = TOKEN, onReq } = {}) {
  return new Promise((resolve, reject) => {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'x-claude-widget-token': token, 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('error', reject);
    if (onReq) onReq(req);
    req.end(data);
  });
}

async function startServer(t, opts = {}) {
  const s = new HookServer({ token: TOKEN, port: 0, ...opts });
  const port = await s.listen();
  t.after(() => s.close());
  return { s, port };
}

const PERM = { session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } };

test('формат ответов allow/deny совпадает с BRIEF', () => {
  assert.equal(decisionBody('allow'), '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}');
  assert.equal(decisionBody('deny', '...'), '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"..."}}}');
  assert.equal(decisionBody('passthrough'), '');
});

test('слушает только 127.0.0.1', async (t) => {
  const { s } = await startServer(t);
  assert.equal(s.server.address().address, '127.0.0.1');
});

test('/event: сразу 200 с пустым телом и событие в шину', async (t) => {
  const { s, port } = await startServer(t);
  const got = new Promise((r) => s.once('event', r));
  const res = await post(port, '/event', { hook_event_name: 'Stop', session_id: 's1' });
  assert.equal(res.status, 200);
  assert.equal(res.body, '');
  assert.equal((await got).hook_event_name, 'Stop');
});

test('неверный токен → 401, событие не принимается', async (t) => {
  const { s, port } = await startServer(t);
  let fired = false; s.on('event', () => { fired = true; });
  const res = await post(port, '/event', { hook_event_name: 'Stop' }, { token: 'bad' });
  assert.equal(res.status, 401);
  assert.equal(fired, false);
});

for (const [decision, expected] of [['allow', 'allow'], ['deny', 'deny']]) {
  test(`/permission: ${decision}`, async (t) => {
    const { s, port } = await startServer(t);
    s.once('permission', ({ id, payload }) => { assert.equal(payload.tool_name, 'Bash'); s.resolve(id, decision, 'нет'); });
    const res = await post(port, '/permission', PERM);
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).hookSpecificOutput.decision.behavior, expected);
  });
}

test('/permission: passthrough («Открыть терминал») — пустой 200', async (t) => {
  const { s, port } = await startServer(t);
  s.once('permission', ({ id }) => s.resolve(id, 'passthrough'));
  const res = await post(port, '/permission', PERM);
  assert.deepEqual(res, { status: 200, body: '' });
});

test('/permission: таймаут — пустой 200 и событие конца', async (t) => {
  const { s, port } = await startServer(t, { getTimeoutMs: () => 1000 });
  const ended = new Promise((r) => s.once('permission-end', r));
  const t0 = Date.now();
  const res = await post(port, '/permission', PERM);
  assert.deepEqual(res, { status: 200, body: '' });
  assert.ok(Date.now() - t0 >= 900);
  assert.equal((await ended).reason, 'timeout');
});

test('/permission: ответ из виджета выключен — сразу пустой 200', async (t) => {
  const { s, port } = await startServer(t, { isAnswering: () => false });
  let fired = false; s.on('permission', () => { fired = true; });
  const res = await post(port, '/permission', PERM);
  assert.deepEqual(res, { status: 200, body: '' });
  assert.equal(fired, false);
});

test('/permission: клиент закрыл соединение — карточка убирается', async (t) => {
  const { s, port } = await startServer(t);
  let clientReq;
  const ended = new Promise((r) => s.once('permission-end', r));
  s.once('permission', () => clientReq.destroy());
  await post(port, '/permission', PERM, { onReq: (r) => { clientReq = r; } }).catch(() => {});
  const e = await ended;
  assert.equal(e.reason, 'client-closed');
  assert.equal(s.pending.size, 0);
});

test('close() отпускает висящие запросы пустым ответом', async (t) => {
  const s = new HookServer({ token: TOKEN, port: 0 });
  const port = await s.listen();
  s.once('permission', () => setImmediate(() => s.close()));
  const res = await post(port, '/permission', PERM);
  assert.deepEqual(res, { status: 200, body: '' });
});

test('занятый порт → берётся свободный', async (t) => {
  const { port } = await startServer(t);
  const s2 = new HookServer({ token: TOKEN, port });
  const p2 = await s2.listen();
  t.after(() => s2.close());
  assert.notEqual(p2, port);
});

// ---- Сквозная проверка настоящей команды хука через sh + curl ----

function runHook(command, stdin) {
  return new Promise((resolve) => {
    const child = execFile('/bin/sh', ['-c', command], { timeout: 15000 }, (err, stdout) => {
      resolve({ code: err ? err.code : 0, stdout: String(stdout) });
    });
    child.stdin.end(stdin);
  });
}

test('команда хука: виджет запущен — событие доходит, permission возвращает решение', { skip: process.platform === 'win32' }, async (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const { s, port } = await startServer(t);
  config.writeCurlrcs(port, TOKEN, p);
  const cmds = hooks.buildCommands(p);

  const got = new Promise((r) => s.once('event', r));
  const ev = await runHook(cmds.event, JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash' }));
  assert.equal(ev.code, 0);
  assert.equal(ev.stdout, ''); // stdout хука пуст — Claude Code не получит лишнего контекста
  assert.equal((await got).tool_name, 'Bash');

  s.once('permission', ({ id }) => s.resolve(id, 'allow'));
  const perm = await runHook(cmds.permission, JSON.stringify(PERM));
  assert.equal(perm.code, 0);
  assert.equal(JSON.parse(perm.stdout).hookSpecificOutput.decision.behavior, 'allow');
});

test('команда хука: виджет выключен — код 0, пустой вывод, быстро', { skip: process.platform === 'win32' }, async (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  // порт, на котором никто не слушает
  const tmp = new HookServer({ token: TOKEN, port: 0 });
  const port = await tmp.listen(); await tmp.close();
  config.writeCurlrcs(port, TOKEN, p);
  const cmds = hooks.buildCommands(p);
  for (const cmd of [cmds.event, cmds.permission]) {
    const t0 = Date.now();
    const r = await runHook(cmd, JSON.stringify(PERM));
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '');
    assert.ok(Date.now() - t0 < 3000, 'hook must not hang');
  }
  // нет даже конфигов curl (виджет удалён) — всё равно код 0
  const missing = hooks.buildCommands(tmpClaude().p);
  const r = await runHook(missing.event, '{}');
  assert.equal(r.code, 0);
});

test('/usage: 200 и данные statusLine в шину, без токена — 401', async (t) => {
  const { s, port } = await startServer(t);
  const got = new Promise((r) => s.once('usage', r));
  const res = await post(port, '/usage', { rate_limits: { five_hour: { used_percentage: 12, resets_at: 1 } } });
  assert.equal(res.status, 200);
  assert.equal((await got).rate_limits.five_hour.used_percentage, 12);
  assert.equal((await post(port, '/usage', {}, { token: 'bad' })).status, 401);
});
