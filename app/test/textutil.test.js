'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { skipAssignments: skip, cleanPrompt } = require('../src/main/textutil');
const { WidgetState } = require('../src/main/state');

test('B-03: присваивания с подстановками, кавычками и вложенностью пропускаются целиком', () => {
  assert.equal(skip(`TOK=$(/usr/local/bin/node -e 'console.log(require("fs").readFileSync(p).toString().slice(0, 4))') ; curl -s http://x`), 'curl -s http://x');
  assert.equal(skip('A="a b $(echo "c d") e" B=`date +%s` node x.js'), 'node x.js');
  assert.equal(skip('X=$(echo $(echo "(nested)")) && ls -la'), 'ls -la');
  assert.equal(skip("S=/tmp/a; TOK='x y'\nnpm test"), 'npm test');
  assert.equal(skip('P=${HOME}/bin export Q=1; make'), 'make');
  assert.equal(skip('A=\\ b cmd'), 'cmd');
});

test('B-03: не разобралось или одни присваивания — команда как есть', () => {
  assert.equal(skip(`TOK=$(node -e 'oops) ; curl x`), `TOK=$(node -e 'oops) ; curl x`);
  assert.equal(skip('A="unterminated cmd'), 'A="unterminated cmd');
  assert.equal(skip('FOO=bar'), 'FOO=bar');
  assert.equal(skip('git log --format=%H'), 'git log --format=%H');
  assert.equal(skip(''), '');
});

test('B-04: служебные обёртки в запросе', () => {
  assert.deepEqual(cleanPrompt('Почини тесты'), { text: 'Почини тесты', from: null });
  assert.deepEqual(
    cleanPrompt('<cross-session-message from="local_abc" from-name="PO: виджет">\nПроверь AC-12\n</cross-session-message>'),
    { text: 'Проверь AC-12', from: 'PO: виджет' });
  assert.deepEqual(
    cleanPrompt('<command-message>review is running…</command-message>\n<command-name>/review</command-name>\n<command-args>high 42</command-args>'),
    { text: '/review high 42', from: null });
  assert.deepEqual(cleanPrompt('<command-name>/clear</command-name>'), { text: '/clear', from: null });
  assert.deepEqual(cleanPrompt('<system-reminder>служебное</system-reminder>\nНастоящий вопрос'), { text: 'Настоящий вопрос', from: null });
  assert.equal(cleanPrompt('<local-command-stdout>ok</local-command-stdout>'), null);
  assert.equal(cleanPrompt('<task-notification><id>1</id></task-notification>'), null);
  assert.equal(cleanPrompt('  '), null);
});

test('B-04: после чистки пусто — остаётся прежний настоящий запрос', () => {
  const st = new WidgetState();
  const sid = 'p1';
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: '/tmp', prompt: 'Добавь тесты' });
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: '<task-notification>done</task-notification>' });
  let [row] = st.snapshot().sessions;
  assert.equal(row.prompt, 'Добавь тесты');
  assert.equal(row.promptFrom, null);
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: '<cross-session-message from="x" from-name="Дизайнер">Готов макет</cross-session-message>' });
  [row] = st.snapshot().sessions;
  assert.equal(row.prompt, 'Готов макет');
  assert.equal(row.promptFrom, 'Дизайнер');
});
