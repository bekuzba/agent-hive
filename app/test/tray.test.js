'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { trayImagePath, buildMenuTemplate, STATES } = require('../src/main/tray');
const { overallState, untilTomorrow, iconHidden } = require('../src/main/overall');
const cwI18n = require('../src/renderer/i18n');
const I18N = require('../src/main/i18n-data.json');

test('трей: картинки на 4 состояния существуют (macOS template @1x/@2x, Windows .ico)', () => {
  for (const s of STATES) {
    for (const p of [trayImagePath(s, 'darwin'), trayImagePath(s, 'darwin').replace('.png', '@2x.png'), trayImagePath(s, 'win32')]) {
      assert.ok(fs.existsSync(p), p);
    }
  }
  assert.match(trayImagePath('working', 'darwin'), /tray-workingTemplate\.png$/);
  assert.match(trayImagePath('bogus', 'win32'), /tray-idle\.ico$/);
  assert.match(trayImagePath('done', 'linux'), /tray-done-32\.png$/);
});

test('overallState: вопрос > работает > готово > простой', () => {
  const S = (sessions, questions = []) => overallState({ sessions: sessions.map((state) => ({ state })), questions }).state;
  assert.equal(S([]), 'idle');
  assert.equal(S(['idle', 'done']), 'done');
  assert.equal(S(['working', 'done']), 'working');
  assert.equal(S(['working', 'done'], [{}]), 'question');
  assert.equal(overallState(null).state, 'idle');
});

test('скрытие иконки: iconHidden и «до завтра»', () => {
  const now = Date.now();
  assert.equal(iconHidden({ hideUntil: 0 }, now), false);
  assert.equal(iconHidden({ hideUntil: -1 }, now), true);
  assert.equal(iconHidden({ hideUntil: now + 1000 }, now), true);
  assert.equal(iconHidden({ hideUntil: now - 1 }, now), false);   // срок вышел — иконка возвращается
  const morning = untilTomorrow(new Date(2026, 11, 9, 13, 0));
  assert.equal(new Date(morning).getDate(), 10);
  assert.equal(new Date(morning).getHours(), 6);
  assert.equal(new Date(untilTomorrow(new Date(2026, 11, 9, 3, 0))).getDate(), 9);   // ночью — сегодня в 06:00
});

test('меню трея: пункты, галочка «Не беспокоить», «Скрыть иконку» ↔ «Показать иконку», все языки', () => {
  const calls = [];
  const on = { open: () => calls.push('open'), dnd: () => {}, hide: (k) => calls.push(k), show: () => calls.push('show'), settings: () => {}, quit: () => {} };
  for (const lang of cwI18n.LANGS) {
    const t = cwI18n.create(I18N, lang).t;
    const m = buildMenuTemplate({ t, prefs: { dnd: true, hideUntil: 0 }, on });
    const labels = m.filter((x) => x.label).map((x) => x.label);
    assert.equal(labels.length, 5, lang);
    assert.ok(labels.every((l) => l && !/^tray\./.test(l)), `${lang}: ${labels}`);
    assert.equal(m[1].checked, true);
    assert.equal(m[2].submenu.length, 3);
  }
  const t = cwI18n.create(I18N, 'ru').t;
  const hidden = buildMenuTemplate({ t, prefs: { dnd: false, hideUntil: -1 }, on });
  assert.equal(hidden[2].label, 'Показать иконку');
  assert.equal(hidden[2].submenu, undefined);
  assert.equal(hidden[1].checked, false);
  const shown = buildMenuTemplate({ t, prefs: { dnd: false, hideUntil: 0 }, on });
  shown[2].submenu[0].click();
  assert.deepEqual(calls, ['1h']);
});

test('Windows: трей снизу экрана — панель открывается вверх, у правого края, в пределах рабочей области', () => {
  const g = require('../src/main/geometry');
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };            // панель задач снизу
  const tray = { x: 1840, y: 1040, width: 24, height: 40 };         // значок в области уведомлений
  const r = g.computePanelBounds(tray, wa, 24, g.PANEL_SIZES.large);
  assert.equal(r.side, 'top');
  assert.ok(r.bounds.y + r.bounds.height <= wa.height);
  assert.ok(r.bounds.x + r.bounds.width <= wa.width && r.bounds.x >= 0);
});
