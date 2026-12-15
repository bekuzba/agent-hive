'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { WidgetState, describeTool } = require('../src/main/state');
const { readSessions } = require('../src/main/sessions');
const { computeExpandedBounds } = require('../src/main/geometry');
const { tmpClaude } = require('./helpers');

const FILE = { pid: 111, sessionId: 's1', cwd: '/Users/me/proj', name: 'proj', status: 'busy', entrypoint: 'cli', startedAt: 1, statusUpdatedAt: 1 };

test('сессия из файла + текущий инструмент из PreToolUse', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'npm test' } });
  const [s] = st.snapshot().sessions;
  assert.equal(s.state, 'working');
  assert.equal(s.tool.name, 'Bash');
  assert.equal(s.tool.detail, 'npm test');
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Bash', tool_use_id: 't1' });
  assert.equal(st.snapshot().sessions[0].tool, null);
});

test('idle из файла → простаивает, без инструмента', () => {
  const st = new WidgetState();
  st.setFiles([{ ...FILE, status: 'idle' }]);
  assert.equal(st.snapshot().sessions[0].state, 'idle');
});

test('субагенты появляются и исчезают по завершении', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Task', tool_use_id: 'a1', tool_input: { description: 'Найти вызовы', subagent_type: 'Explore' } });
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 'a2', tool_input: { description: 'Тесты' } });
  let { agents } = st.snapshot();
  assert.equal(agents.length, 2);
  assert.equal(agents[0].type, 'Explore');
  assert.equal(agents[0].sessionName, 'proj');
  assert.equal(agents[1].type, 'general-purpose');
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Task', tool_use_id: 'a1' });
  agents = st.snapshot().agents;
  assert.deepEqual(agents.map((a) => a.id), ['a2']);
  st.handleEvent({ hook_event_name: 'SessionEnd', session_id: 's1' });
  assert.equal(st.snapshot().agents.length, 0);
});

test('разрешение: карточка с инструментом и командой, сессия в состоянии «вопрос»', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.addPermission({ id: 'p1', payload: { session_id: 's1', tool_name: 'Bash', tool_input: { command: 'rm -rf x' } }, createdAt: 1, expiresAt: 2 });
  const snap = st.snapshot();
  assert.equal(snap.questions[0].title, 'q.allowCommand');
  assert.equal(snap.questions[0].subject, 'rm -rf x');
  assert.equal(snap.questions[0].sessionName, 'proj');
  assert.equal(snap.sessions[0].state, 'question');
  assert.equal(snap.sessions[0].waitingFor, 'permission');
  st.removeQuestion('p1');
  assert.equal(st.snapshot().questions.length, 0);
});

test('AskUserQuestion / ExitPlanMode / Notification — карточки без разрешения', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'AskUserQuestion', tool_use_id: 'q1', tool_input: { questions: [{ question: 'Какой вариант?' }] } });
  let q = st.snapshot().questions;
  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'question');
  assert.equal(q[0].subject, 'Какой вариант?');
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'AskUserQuestion', tool_use_id: 'q1' });
  assert.equal(st.snapshot().questions.length, 0);

  st.handleEvent({ hook_event_name: 'Notification', session_id: 's1', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' });
  assert.equal(st.snapshot().questions.length, 0, 'idle_prompt игнорируется');
  st.handleEvent({ hook_event_name: 'Notification', session_id: 's1', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' });
  q = st.snapshot().questions;
  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'notification');
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 's1' });
  assert.equal(st.snapshot().questions.length, 0);
});

test('сессия только из хуков (без файла) видна до SessionEnd', () => {
  const st = new WidgetState();
  st.handleEvent({ hook_event_name: 'SessionStart', session_id: 'h1', cwd: '/tmp/x' });
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 'h1' });
  let s = st.snapshot().sessions;
  assert.equal(s.length, 1);
  assert.equal(s[0].name, 'x');
  assert.equal(s[0].state, 'working');
  st.handleEvent({ hook_event_name: 'SessionEnd', session_id: 'h1' });
  s = st.snapshot().sessions;
  assert.equal(s.length, 0);
});

test('describeTool: команда, файл, URL, MCP', () => {
  assert.equal(describeTool('Edit', { file_path: '/a/b.ts' }), '/a/b.ts');
  assert.equal(describeTool('WebFetch', { url: 'https://x' }), 'https://x');
  assert.equal(describeTool('Bash', { command: 'a\n  b' }), 'a b');
  assert.equal(describeTool('mcp__srv__tool', { q: 'hello' }), 'hello');
});

test('readSessions: только <pid>.json живых процессов, *.key игнорируются', (t) => {
  const { dir, p, cleanup } = tmpClaude(); t.after(cleanup);
  fs.mkdirSync(p.sessions);
  fs.writeFileSync(path.join(p.sessions, `${process.pid}.json`), JSON.stringify({ ...FILE, pid: process.pid }));
  fs.writeFileSync(path.join(p.sessions, `${process.pid}.abc.key`), 'x');
  fs.writeFileSync(path.join(p.sessions, '999999.json'), JSON.stringify({ ...FILE, pid: 999999 }));
  fs.writeFileSync(path.join(p.sessions, '5.json'), '{broken');
  const list = readSessions(p.sessions);
  assert.equal(list.length, 1);
  assert.equal(list[0].pid, process.pid);
  assert.equal(list[0].status, 'busy');
  assert.deepEqual(readSessions(path.join(dir, 'nope')), []);
});

test('геометрия: панель раскрывается к центру экрана и не выходит за workArea', () => {
  const wa = { x: 0, y: 25, width: 1440, height: 875 };
  const tr = computeExpandedBounds({ x: 1350, y: 50 }, wa);
  assert.equal(tr.anchor, 'top-right');
  assert.deepEqual(tr.bounds, { x: 1350 + 84 - 360, y: 50, width: 360, height: 480 });
  const bl = computeExpandedBounds({ x: 10, y: 800 }, wa);
  assert.equal(bl.anchor, 'bottom-left');
  assert.deepEqual(bl.bounds, { x: 10, y: 800 + 84 - 480, width: 360, height: 480 });
  const small = computeExpandedBounds({ x: 0, y: 25 }, { x: 0, y: 25, width: 300, height: 400 });
  assert.deepEqual(small.bounds, { x: 0, y: 25, width: 300, height: 400 }); // не помещается — ужимается до workArea
});

test('«Claude закончил»: busy → idle при закрытой панели, сброс при раскрытии', () => {
  const st = new WidgetState();
  st.setFiles([FILE]); // busy
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'Добавь тесты\nдля парсера' });
  st.setFiles([{ ...FILE, status: 'idle', statusUpdatedAt: Date.now() + 1000 }]);
  let [s] = st.snapshot().sessions;
  assert.equal(s.state, 'done');
  assert.equal(s.lastPrompt, 'Добавь тесты для парсера');
  assert.ok(s.doneAt);
  // наведение/раскрытие: галочка снята, строка помечена как недавно завершённая
  st.setPanelOpen(true);
  [s] = st.snapshot().sessions;
  assert.equal(s.state, 'idle');
  assert.equal(s.recentDone, true);
  st.setPanelOpen(false);
  assert.equal(st.snapshot().sessions[0].recentDone, false);
});

test('«Claude закончил»: Stop при открытой панели не отмечается; приоритет вопроса', () => {
  const st = new WidgetState();
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 'h1', cwd: '/tmp/a' });
  st.setPanelOpen(true);
  st.handleEvent({ hook_event_name: 'Stop', session_id: 'h1' });
  assert.equal(st.snapshot().sessions[0].state, 'idle');
  st.setPanelOpen(false);
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 'h1' });
  st.handleEvent({ hook_event_name: 'Stop', session_id: 'h1' });
  assert.equal(st.snapshot().sessions[0].state, 'done');
  st.handleEvent({ hook_event_name: 'Notification', session_id: 'h1', notification_type: 'permission_prompt', message: 'x' });
  assert.equal(st.snapshot().sessions[0].state, 'question');
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 'h1' });
  assert.equal(st.snapshot().sessions[0].state, 'working');
});

test('действия сессии: кольцевой буфер на 20, показываем 5 новых первыми, ✓/✗', () => {
  const { ACTIONS_KEPT, ACTIONS_SHOWN } = require('../src/main/state');
  const st = new WidgetState();
  const sid = 'act-1';
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: '/tmp/p', prompt: 'Почини   тесты' });
  for (let i = 0; i < 25; i++) {
    st.handleEvent({ hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Bash', tool_use_id: `t${i}`, tool_input: { command: `echo ${i}` } });
    st.handleEvent({ hook_event_name: i === 24 ? 'PostToolUseFailure' : 'PostToolUse', session_id: sid, tool_name: 'Bash', tool_use_id: `t${i}` });
  }
  assert.equal(st.actions.get(sid).length, ACTIONS_KEPT);
  assert.equal(st.actions.get(sid)[0].id, 't5'); // старые вытеснены
  const [row] = st.snapshot().sessions;
  assert.equal(row.prompt, 'Почини тесты');
  assert.equal(row.actions.length, ACTIONS_SHOWN);
  assert.deepEqual(row.actions.map((a) => a.id), ['t24', 't23', 't22', 't21', 't20']);
  assert.equal(row.actions[0].ok, false);
  assert.equal(row.actions[1].ok, true);
  assert.equal(row.actions[0].detail, 'echo 24');
  assert.ok(row.actions[0].endedAt >= row.actions[0].startedAt);
});

test('действия сессии: текущее без конца, ошибка в tool_response, без tool_use_id, mcp-имя', () => {
  const st = new WidgetState();
  const sid = 'act-2';
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Read', tool_use_id: 'r1', tool_input: { file_path: '/a/b.js' } });
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Read', tool_use_id: 'r1', tool_response: { is_error: true } });
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'mcp__srv__do', tool_input: {} });
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'mcp__srv__do' });
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: '/a/c.js' } });
  const acts = st.snapshot().sessions[0].actions;
  assert.deepEqual(acts.map((a) => [a.tool, a.ok]), [['Edit', null], ['srv·do', true], ['Read', false]]);
  assert.equal(acts[0].endedAt, null);
  // конец сессии чистит буфер
  st.handleEvent({ hook_event_name: 'SessionEnd', session_id: sid });
  assert.equal(st.actions.has(sid), false);
});

test('Bash: ведущие присваивания пропускаются, первая осмысленная команда', () => {
  const d = (command) => describeTool('Bash', { command });
  assert.equal(d('S=/tmp/x; TOK=abc\necho hi'), 'echo hi');
  assert.equal(d('export PATH="/usr/local/bin:$PATH" && npm test'), 'npm test');
  assert.equal(d('A=1 B=$(date +%s) node x.js'), 'node x.js');
  assert.equal(d("X='a b' ; cd /tmp && ls"), 'cd /tmp && ls');
  assert.equal(d('FOO=bar'), 'FOO=bar'); // только присваивание — как есть
  assert.equal(d('npm run lint'), 'npm run lint');
  assert.equal(d('git log --format=%H -n 1'), 'git log --format=%H -n 1');
});

test('фоновый агент живёт до SubagentStop, а не до PostToolUse', () => {
  const st = new WidgetState();
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 't1', tool_input: { description: 'research', subagent_type: 'Explore' } });
  st.handleEvent({ hook_event_name: 'SubagentStart', session_id: 's1', agent_id: 'a1', agent_type: 'Explore' });
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 't1' });
  assert.equal(st.agents.size, 1);
  st.handleEvent({ hook_event_name: 'SubagentStop', session_id: 's1', agent_id: 'a1', agent_type: 'Explore' });
  assert.equal(st.agents.size, 0);
});

test('свежий хук важнее устаревшего статуса idle из файла сессии', () => {
  const st = new WidgetState();
  st.setFiles([{ pid: 1, sessionId: 's1', cwd: '/x', status: 'idle', statusUpdatedAt: Date.now() - 60000, entrypoint: 'claude-desktop' }]);
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'hi' });
  assert.equal(st.sessions()[0].state, 'working');
});

test('провайдер события попадает в строку сессии и карточку разрешения', () => {
  const { WidgetState } = require('../src/main/state');
  const s = new WidgetState();
  s.handleEvent({ hook_event_name: 'SessionStart', session_id: 'cx1', cwd: '/Users/me/projects/shop-api', provider: 'codex' });
  s.addPermission({ id: 'p1', payload: { session_id: 'cx1', tool_name: 'Bash', tool_input: { command: 'ls' }, provider: 'codex' }, expiresAt: Date.now() + 1000 });
  const snap = s.snapshot();
  assert.strictEqual(snap.sessions[0].provider, 'codex');
  assert.strictEqual(snap.questions[0].provider, 'codex');
  s.handleEvent({ hook_event_name: 'SessionStart', session_id: 'cl1', cwd: '/Users/me/p2' });
  assert.strictEqual(s.snapshot().sessions.find((x) => x.sessionId === 'cl1').provider, 'claude');
});

test('фоновый агент без SubagentStart не пропадает после PostToolUse', () => {
  const st = new WidgetState();
  st.handleEvent({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 't1', tool_input: { description: 'design', subagent_type: 'figma-designer', run_in_background: true } });
  st.handleEvent({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 't1', tool_input: { run_in_background: true }, tool_response: 'Async agent launched successfully. agentId: abc123' });
  assert.equal(st.snapshot().agents.length, 1);
  st.handleEvent({ hook_event_name: 'SubagentStart', session_id: 's1', agent_id: 'abc123', agent_type: 'figma-designer' });
  assert.equal(st.snapshot().agents.length, 1);
  st.handleEvent({ hook_event_name: 'SubagentStop', session_id: 's1', agent_id: 'abc123', agent_type: 'figma-designer' });
  assert.equal(st.snapshot().agents.length, 0);
});
