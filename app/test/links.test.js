'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const links = require('../src/main/links');
const cwI18n = require('../src/renderer/i18n');
const I18N = require('../src/main/i18n-data.json');

test('ссылки проекта: https и ключи repo/donate/license', () => {
  for (const k of ['repo', 'license']) assert.match(links[k], /^https:\/\//);
  assert.match(links.donate.sponsors, /^https:\/\//);
});

test('«О программе»: строки на всех языках', () => {
  for (const lang of cwI18n.LANGS) {
    const t = cwI18n.create(I18N, lang).t;
    for (const k of ['section.about', 'about.repo', 'about.license', 'about.donate']) assert.notEqual(t(k), k, `${lang} ${k}`);
    assert.ok(t('about.version', { version: '0.3.0' }).includes('0.3.0'), lang);
  }
});

test('упаковка: Hive, версия 0.4.0, артефакты и appId', () => {
  const p = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(p.name, 'agent-hive');
  assert.equal(p.productName, 'Hive');
  assert.equal(p.version, '0.4.0');
  assert.equal(p.build.appId, 'io.github.agenthive.hive');
  assert.equal(p.build.mac.artifactName, 'Hive-${version}.${ext}');
  assert.equal(p.build.nsis.artifactName, 'Hive-Setup-${version}.${ext}');
});

test('реквизиты USDT TRC20: адрес совпадает с утверждённым, формат Tron', () => {
  assert.equal(links.donate.usdtTrc20, 'TLc7S1qkrs8E547BxYrbhHQUuY1fsKEwLo');
  assert.match(links.donate.usdtTrc20, /^T[1-9A-HJ-NP-Za-km-z]{33}$/);
});

test('подэкран пожертвований: адрес в интерфейсе берётся из state.links, строки на 5 языках', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.ok(src.includes('S.links.usdtTrc20'));
  assert.ok(!src.includes('TLc7S1qkrs8E547BxYrbhHQUuY1fsKEwLo'));   // адрес не продублирован в коде renderer
  for (const lang of cwI18n.LANGS) {
    const t = cwI18n.create(I18N, lang).t;
    for (const k of ['donate.back', 'donate.sponsors', 'donate.usdt', 'donate.copy', 'donate.copied', 'donate.warning', 'donate.thanks', 'donate.repo']) assert.notEqual(t(k), k, lang + ' ' + k);
    assert.match(t('donate.warning'), /TRC20/);
  }
});
