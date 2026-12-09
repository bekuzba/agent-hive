'use strict';
// DEV-22 «Да, и больше не спрашивать»: варианты берём только из permission_suggestions Claude Code
// (docs: https://code.claude.com/docs/en/hooks, PermissionRequest) и возвращаем запись как есть.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { HookServer, decisionBody } = require('../src/main/server');
const { permissionOptions, WidgetState } = require('../src/main/state');

// Пример из документации.
const DOC_SUGGESTION = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm -rf node_modules' }], behavior: 'allow', destination: 'localSettings' };

test('permissionOptions: addRules/allow → «always», setMode acceptEdits → «edits», чужое игнорируется', () => {
  const opts = permissionOptions([
    DOC_SUGGESTION,
    { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
    { type: 'setMode', mode: 'bypassPermissions', destination: 'session' },        // не предлагаем
    { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'deny', destination: 'localSettings' }, // не allow
    { type: 'addDirectories', directories: ['/x'], destination: 'session' },
    { type: 'addRules', rules: [{ toolName: 'Edit' }], behavior: 'allow', destination: 'weird' },       // неизвестное место
    null, 'x',
  ]);
  assert.deepEqual(opts, [
    { index: 0, kind: 'always', rule: 'Bash(rm -rf node_modules)', dest: 'localSettings' },
    { index: 1, kind: 'edits', rule: null, dest: 'session' },
  ]);
  assert.deepEqual(permissionOptions(undefined), []);
  assert.deepEqual(permissionOptions([]), []);
  assert.equal(permissionOptions([{ type: 'addRules', rules: [{ toolName: 'mcp__github__get_issue' }], behavior: 'allow', destination: 'userSettings' }])[0].rule, 'mcp__github__get_issue');
});

test('state: у вопроса есть options только если Claude Code прислал предложения', () => {
  const st = new WidgetState();
  st.addPermission({ id: 'p1', payload: { session_id: 's', tool_name: 'Bash', tool_input: { command: 'ls' }, permission_suggestions: [DOC_SUGGESTION] }, expiresAt: Date.now() + 1e5 });
  st.addPermission({ id: 'p2', payload: { session_id: 's', tool_name: 'Bash', tool_input: { command: 'ls' } }, expiresAt: Date.now() + 1e5 });
  assert.equal(st.questions.get('p1').options.length, 1);
  assert.deepEqual(st.questions.get('p2').options, []);   // без предложений — обычная кнопка
});

test('decisionBody: updatedPermissions — запись байт-в-байт; без неё ответ прежний', () => {
  assert.equal(
    decisionBody('allow', null, [DOC_SUGGESTION]),
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedPermissions: [DOC_SUGGESTION] } } }));
  assert.equal(decisionBody('allow'), '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}');
  assert.equal(decisionBody('deny', 'no', [DOC_SUGGESTION]), '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"no"}}}');
});

test('сервер: выбранная запись из permission_suggestions уходит в ответе хука', async () => {
  const server = new HookServer({ token: 't', port: 0, getTimeoutMs: () => 5000 });
  const port = await server.listen();
  const payload = { session_id: 's', tool_name: 'Bash', tool_input: { command: 'npm test' }, permission_suggestions: [DOC_SUGGESTION, { type: 'setMode', mode: 'acceptEdits', destination: 'session' }] };
  const reply = new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/permission', method: 'POST', headers: { 'X-Claude-Widget-Token': 't', 'Content-Type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve(b));
    });
    req.on('error', reject); req.end(JSON.stringify(payload));
  });
  const id = await new Promise((r) => server.once('permission', (p) => r(p.id)));
  assert.deepEqual(server.suggestionAt(id, 0), DOC_SUGGESTION);
  assert.equal(server.suggestionAt(id, 9), undefined);
  assert.ok(server.resolve(id, 'allow', null, 'user', [server.suggestionAt(id, 0)]));
  const body = JSON.parse(await reply);
  assert.deepEqual(body.hookSpecificOutput.decision, { behavior: 'allow', updatedPermissions: [DOC_SUGGESTION] });
  await server.close();
});
