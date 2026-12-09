'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const links = require('../src/main/links');
const cwI18n = require('../src/renderer/i18n');
const I18N = require('../src/main/i18n-data.json');

test('ссылки проекта: https и ключи repo/donate/license', () => {
  for (const k of ['repo', 'donate', 'license']) assert.match(links[k], /^https:\/\//);
});

test('«О программе»: строки на всех языках', () => {
  for (const lang of cwI18n.LANGS) {
    const t = cwI18n.create(I18N, lang).t;
    for (const k of ['section.about', 'about.repo', 'about.license', 'about.donate']) assert.notEqual(t(k), k, `${lang} ${k}`);
    assert.ok(t('about.version', { version: '0.2.0' }).includes('0.2.0'), lang);
  }
});

test('упаковка: Hive, версия 0.2.0, артефакты и appId', () => {
  const p = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(p.name, 'agent-hive');
  assert.equal(p.productName, 'Hive');
  assert.equal(p.version, '0.2.0');
  assert.equal(p.build.appId, 'io.github.agenthive.hive');
  assert.equal(p.build.mac.artifactName, 'Hive-${version}.${ext}');
  assert.equal(p.build.nsis.artifactName, 'Hive-Setup-${version}.${ext}');
});
