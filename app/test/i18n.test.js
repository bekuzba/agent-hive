'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const i18n = require('../src/renderer/i18n');

const dir = path.join(__dirname, '..', 'src', 'renderer', 'design');
global.window = {};
require(path.join(dir, 'i18n.js'));
const DICTS = global.window.I18N;

test('есть все 5 языков, наборы ключей совпадают с en (с учётом форм мн. числа)', () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...i18n.LANGS].sort());
  const base = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '');
  const enKeys = new Set(Object.keys(DICTS.en).map(base));
  for (const lang of i18n.LANGS) {
    const keys = new Set(Object.keys(DICTS[lang]).map(base));
    assert.deepEqual([...enKeys].filter((k) => !keys.has(k)), [], lang);
    for (const k of Object.keys(i18n.EXTRA.en)) assert.ok(i18n.EXTRA[lang][k], `${lang} extra ${k}`);
  }
});

test('все ключи, которые использует UI, существуют в каждом языке', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8')
    + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8')
    + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'team-ui.js'), 'utf8')
    + fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'state.js'), 'utf8');
  const used = new Set([...src.matchAll(/['":]((?:tab|summary|title|orb|section|q|session|env|time|agents|hooks|empty|term|set)\.[A-Za-z]+)['";]/g)].map((m) => m[1]));
  for (const m of src.matchAll(/['"`](team\.[A-Za-z.]+)['"`]/g)) used.add(m[1]);
  assert.ok([...used].filter((k) => k.startsWith('team.')).length > 40, 'team keys scanned');
  assert.ok(used.size > 50, `found ${used.size}`);
  for (const lang of i18n.LANGS) {
    const L = i18n.create(DICTS, lang);
    for (const k of used) {
      const v = L.t(k, { count: 2, tool: 'Bash', n: 1, h: 1, m: 1, terminal: 'X', path: 'p', line: 1, reason: 'r' });
      assert.notEqual(v, k, `${lang}: ${k}`);
    }
  }
});

test('множественное число: ru 1/3/5, en 1/2, ja без форм', () => {
  const ru = i18n.create(DICTS, 'ru');
  assert.equal(ru.t('summary.question', { count: 1 }), '1 вопрос');
  assert.equal(ru.t('summary.question', { count: 3 }), '3 вопроса');
  assert.equal(ru.t('summary.question', { count: 5 }), '5 вопросов');
  const en = i18n.create(DICTS, 'en');
  assert.equal(en.t('summary.question', { count: 1 }), '1 question');
  assert.equal(en.t('summary.question', { count: 2 }), '2 questions');
  const ja = i18n.create(DICTS, 'ja');
  assert.match(ja.t('summary.question', { count: 3 }), /3/);
  assert.equal(ja.htmlLang, 'ja');
});

test('выбор языка: явный, системный, запасной en', () => {
  assert.equal(i18n.resolveLang('es', ['ru-RU']), 'es');
  assert.equal(i18n.resolveLang('system', ['ru-RU']), 'ru');
  assert.equal(i18n.resolveLang('system', ['zh-Hans-CN']), 'zh-CN');
  assert.equal(i18n.resolveLang('system', ['ja']), 'ja');
  assert.equal(i18n.resolveLang('system', ['de-DE']), 'en');
  assert.equal(i18n.resolveLang('system', ['de-DE', 'es-MX']), 'es');
  assert.equal(i18n.resolveLang(undefined, []), 'en');
});

test('неизвестный ключ возвращается как есть, нет перевода — английский', () => {
  const ru = i18n.create({ en: { 'a.b': 'EN {{x}}' }, ru: {} }, 'ru');
  assert.equal(ru.t('a.b', { x: 1 }), 'EN 1');
  assert.equal(ru.t('no.such'), 'no.such');
});

test('карточка «Claude Code не найден»: строки на всех языках', () => {
  for (const lang of i18n.LANGS) {
    const L = i18n.create(DICTS, lang);
    for (const k of ['claude.missingTitle', 'claude.missingText', 'claude.install', 'claude.docs', 'claude.recheck', 'claude.installHint']) assert.notEqual(L.t(k), k, `${lang}: ${k}`);
  }
});
