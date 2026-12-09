'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { shouldNotifyDone, formatDuration, doneContent, ICON } = require('../src/main/notify');
const { WidgetState } = require('../src/main/state');
const cwI18n = require('../src/renderer/i18n');
const I18N = require('../src/main/i18n-data.json');

const OK = { panelOpen: false, dnd: false, notifyDone: true, durationMs: 45000 };

test('условия показа: панель закрыта, DND выключен, настройка включена, задача ≥ 30 с', () => {
  assert.equal(shouldNotifyDone(OK), true);
  assert.equal(shouldNotifyDone({ ...OK, panelOpen: true }), false);
  assert.equal(shouldNotifyDone({ ...OK, dnd: true }), false);
  assert.equal(shouldNotifyDone({ ...OK, notifyDone: false }), false);
  assert.equal(shouldNotifyDone({ ...OK, durationMs: 29999 }), false);
  assert.equal(shouldNotifyDone({ ...OK, durationMs: 30000 }), true);
  assert.equal(shouldNotifyDone({ ...OK, durationMs: null }), false);   // время начала неизвестно — не уведомляем
});

test('длительность и тексты на всех языках: «4 мин 12 с», «1 ч 5 мин», без запроса', () => {
  const ru = cwI18n.create(I18N, 'ru').t;
  assert.equal(formatDuration(252000, ru), '4 мин 12 с');
  assert.equal(formatDuration(3900000, ru), '1 ч 5 мин');
  const c = doneContent({ t: ru, cwd: '/Users/x/Projects/widget/', prompt: 'Добавь   тесты\nдля парсера', durationMs: 252000 });
  assert.equal(c.title, 'widget — готово');
  assert.equal(c.body, 'Добавь тесты для парсера · 4 мин 12 с');
  assert.equal(doneContent({ t: ru, cwd: 'C:\\Work\\app', prompt: null, durationMs: 31000 }).body, 'Работа закончена · 0 мин 31 с');
  for (const lang of cwI18n.LANGS) {
    const t = cwI18n.create(I18N, lang).t;
    const x = doneContent({ t, cwd: '/a/b', prompt: 'x'.repeat(200), durationMs: 90000 });
    assert.ok(x.title.includes('b') && !x.title.includes('{{'), lang);
    assert.ok(!x.body.includes('{{') && x.body.length < 120, lang);   // запрос усечён до одной строки
  }
  assert.ok(fs.existsSync(ICON));
});

test('state: событие finished с длительностью работы — один раз за завершение', () => {
  const st = new WidgetState();
  const seen = [];
  st.on('finished', (e) => seen.push(e));
  const t0 = Date.now();
  const orig = Date.now;
  try {
    Date.now = () => t0;
    st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: '/p/widget', prompt: 'Сделай ревью' });
    Date.now = () => t0 + 62000;
    st.handleEvent({ hook_event_name: 'Stop', session_id: 's1', cwd: '/p/widget' });
    st.handleEvent({ hook_event_name: 'Stop', session_id: 's1', cwd: '/p/widget' });   // повтор — не дублируем
  } finally { Date.now = orig; }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].durationMs, 62000);
  assert.equal(seen[0].cwd, '/p/widget');
  assert.equal(seen[0].prompt, 'Сделай ревью');
});

test('state: при открытой панели «закончил» не сообщается', () => {
  const st = new WidgetState();
  let n = 0;
  st.on('finished', () => { n += 1; });
  st.setPanelOpen(true);
  st.handleEvent({ hook_event_name: 'UserPromptSubmit', session_id: 's2', cwd: '/p', prompt: 'x' });
  st.handleEvent({ hook_event_name: 'Stop', session_id: 's2', cwd: '/p' });
  assert.equal(n, 0);
});

test('меню трея: «Готово: папка · запрос», не больше 3, клик открывает сессию', () => {
  const { buildMenuTemplate } = require('../src/main/tray');
  const ru = cwI18n.create(I18N, 'ru').t;
  const focused = [];
  const done = [1, 2, 3, 4].map((i) => ({ sessionId: `s${i}`, name: `p${i}`, prompt: i === 1 ? '' : 'x'.repeat(60) }));
  const m = buildMenuTemplate({ t: ru, prefs: { dnd: false, hideUntil: 0 }, done, on: { focus: (s) => focused.push(s) } });
  assert.equal(m[0].label, 'Готово: p1');
  assert.ok(m[1].label.startsWith('Готово: p2 · ') && m[1].label.length < 70);
  m[0].click();
  assert.deepEqual(focused, ['s1']);
  assert.equal(m.filter((x) => /^Готово/.test(x.label || '')).length, 3);
});
