'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WidgetState } = require('../src/main/state');
const { lastAssistantText, isTranscriptPath, readLastReply, cleanReply, REPLY_MAX } = require('../src/main/transcript');
const { readSessions, readSessionsAsync } = require('../src/main/sessions');

const FILE = { pid: 111, sessionId: 's1', cwd: '/p/proj', name: 'proj', status: 'busy', entrypoint: 'cli', startedAt: 1, statusUpdatedAt: 1 };
const ev = (name, extra = {}) => ({ hook_event_name: name, session_id: 's1', cwd: '/p/proj', ...extra });

test('Stop с last_assistant_message: ответ виден в сессии, пока панель открыта и закрыта', () => {
  for (const panelOpen of [false, true]) {
    const st = new WidgetState();
    st.panelOpen = panelOpen;
    st.setFiles([FILE]);
    st.handleEvent(ev('UserPromptSubmit', { prompt: 'сделай X' }));
    st.handleEvent(ev('Stop', { last_assistant_message: 'Готово: X сделан.' }));
    st.setFiles([{ ...FILE, status: 'idle', statusUpdatedAt: Date.now() + 10 }]);
    const [s] = st.snapshot().sessions;
    assert.equal(s.reply, 'Готово: X сделан.');
    assert.ok(s.replyAt > 0);
  }
});

test('ответ скрыт, пока сессия работает, и сбрасывается новым запросом', () => {
  const st = new WidgetState();
  st.setFiles([{ ...FILE, status: 'idle' }]);
  st.handleEvent(ev('UserPromptSubmit', { prompt: 'a' }));
  st.handleEvent(ev('Stop', { last_assistant_message: 'ответ 1' }));
  assert.equal(st.snapshot().sessions[0].reply, 'ответ 1');
  st.handleEvent(ev('UserPromptSubmit', { prompt: 'b' }));
  st.setFiles([{ ...FILE, status: 'busy' }]);
  const s = st.snapshot().sessions[0];
  assert.equal(s.reply, '');
  assert.equal(s.replyAt, null);
});

test('Stop без текста, но с transcript_path: просим main прочитать транскрипт', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  const got = [];
  st.on('reply-needed', (x) => got.push(x));
  st.handleEvent(ev('UserPromptSubmit', { prompt: 'a' }));
  st.handleEvent(ev('Stop', { transcript_path: '/c/projects/x/s1.jsonl' }));
  assert.deepEqual(got, [{ sessionId: 's1', transcriptPath: '/c/projects/x/s1.jsonl' }]);
  assert.equal(st.setReply('s1', '  из транскрипта\n\n\n\nконец '), true);
  assert.equal(st.setReply('s1', 'из транскрипта\n\nконец'), false);   // тот же текст — без лишнего события
  st.setFiles([{ ...FILE, status: 'idle' }]);
  assert.equal(st.snapshot().sessions[0].reply, 'из транскрипта\n\nконец');
});

test('прерывание (Esc): busy → idle без Stop снимает «занято», инструмент и вопрос-уведомление', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.handleEvent(ev('UserPromptSubmit', { prompt: 'a' }));
  st.handleEvent(ev('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'sleep 100' } }));
  st.handleEvent(ev('Notification', { notification_type: 'permission_prompt', message: 'Claude needs permission' }));
  assert.equal(st.snapshot().sessions[0].state, 'question');
  st.setFiles([{ ...FILE, status: 'idle', statusUpdatedAt: Date.now() - 5000 }]);   // файл «старее» хука: раньше сессия застревала
  const s = st.snapshot().sessions[0];
  assert.notEqual(s.state, 'working');
  assert.notEqual(s.state, 'question');
  assert.equal(s.tool, null);
  assert.equal(st.snapshot().questions.length, 0);
});

test('прерывание не стирает вопрос-разрешение', () => {
  const st = new WidgetState();
  st.setFiles([FILE]);
  st.addPermission({ id: 'p1', payload: { session_id: 's1', tool_name: 'Bash', tool_input: { command: 'ls' } }, createdAt: 1, expiresAt: 2 });
  st.setFiles([{ ...FILE, status: 'idle' }]);
  assert.equal(st.snapshot().questions.length, 1);
});

test('транскрипт: последний текст ассистента, мимо tool_use и субагентов', () => {
  const lines = [
    { type: 'user', message: { role: 'user', content: 'привет' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Первый' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Итог:' }, { type: 'text', text: 'всё сделано' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: {} }] } },
    { type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'чужой агент' }] } },
  ].map((o) => JSON.stringify(o));
  assert.equal(lastAssistantText(['{"обрыв', ...lines, ''].join('\n')), 'Итог:\n\nвсё сделано');
  assert.equal(lastAssistantText('мусор\n{}'), '');
});

test('cleanReply ограничивает длину', () => {
  const r = cleanReply('я'.repeat(REPLY_MAX + 500));
  assert.equal(r.length, REPLY_MAX);
  assert.ok(r.endsWith('…'));
});

test('транскрипт читается только внутри каталога Claude', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-tr-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-out-'));
  const body = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'секрет' }] } }) + '\n';
  fs.mkdirSync(path.join(root, 'projects'));
  const inside = path.join(root, 'projects', 's1.jsonl');
  const out = path.join(outside, 's1.jsonl');
  fs.writeFileSync(inside, body); fs.writeFileSync(out, body);
  assert.equal(await readLastReply(inside, root), 'секрет');
  assert.equal(await readLastReply(out, root), '');
  assert.equal(await readLastReply(path.join(root, '..', path.basename(outside), 's1.jsonl'), root), '');
  assert.equal(isTranscriptPath(path.join(root, 'settings.json'), root), false);
  assert.equal(isTranscriptPath('relative/s.jsonl', root), false);
  assert.equal(await readLastReply(path.join(root, 'projects', 'нет.jsonl'), root), '');
});

test('readSessionsAsync даёт тот же результат, что readSessions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-ss-'));
  fs.writeFileSync(path.join(dir, '10.json'), JSON.stringify({ pid: 10, sessionId: 'a', cwd: '/x', status: 'busy', startedAt: 2 }));
  fs.writeFileSync(path.join(dir, '11.json'), JSON.stringify({ pid: 11, sessionId: 'b', cwd: '/y', status: 'idle', startedAt: 1 }));
  fs.writeFileSync(path.join(dir, '12.json'), '{broken');
  fs.writeFileSync(path.join(dir, 'x.key'), 'k');
  const alive = (pid) => pid !== 11 || true;
  assert.deepEqual(await readSessionsAsync(dir, alive), readSessions(dir, alive));
  assert.deepEqual((await readSessionsAsync(dir, (p) => p === 10)).map((s) => s.sessionId), ['a']);
  assert.deepEqual(await readSessionsAsync(path.join(dir, 'нет'), alive), []);
});
