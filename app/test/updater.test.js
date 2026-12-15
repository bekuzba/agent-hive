'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const U = require('../src/main/updater');
const config = require('../src/main/config');
const cwI18n = require('../src/renderer/i18n');
const links = require('../src/main/links');

test('compareVersions: порядок semver, префикс v, пререлиз старше релиза, мусор → 0', () => {
  assert.equal(U.compareVersions('0.3.0', '0.2.1'), 1);
  assert.equal(U.compareVersions('v0.2.1', '0.2.1'), 0);
  assert.equal(U.compareVersions('0.2.1', '0.10.0'), -1);
  assert.equal(U.compareVersions('0.3.0-beta.1', '0.3.0'), -1);
  assert.equal(U.compareVersions('0.3.0', '0.3.0-beta.1'), 1);
  assert.equal(U.compareVersions('latest', '0.1.0'), 0);
});

test('updateMode: Win и AppImage — auto; mac и .deb — notify; не упакованное — off', () => {
  assert.equal(U.updateMode({ platform: 'win32', env: {} }), 'auto');
  assert.equal(U.updateMode({ platform: 'linux', env: { APPIMAGE: '/x/Hive.AppImage' } }), 'auto');
  assert.equal(U.updateMode({ platform: 'linux', env: {} }), 'notify');
  assert.equal(U.updateMode({ platform: 'darwin', env: {} }), 'notify');
  assert.equal(U.updateMode({ platform: 'win32', env: {}, isPackaged: false }), 'off');
  assert.equal(U.updateMode({ platform: 'freebsd', env: {} }), 'off');
});

test('parseLatestRelease: пропускает черновики, пререлизы и странные теги', () => {
  assert.deepEqual(U.parseLatestRelease({ tag_name: 'v0.3.0' }), { version: '0.3.0' });
  assert.equal(U.parseLatestRelease({ tag_name: 'v0.3.0', draft: true }), null);
  assert.equal(U.parseLatestRelease({ tag_name: 'v0.3.0', prerelease: true }), null);
  assert.equal(U.parseLatestRelease({ tag_name: '../../evil' }), null);
  assert.equal(U.parseLatestRelease(null), null);
});

test('releasePageUrl: строится из проверенной версии на адресе репозитория', () => {
  assert.equal(U.releasePageUrl('0.3.0'), `${links.repo}/releases/tag/v0.3.0`);
  assert.equal(U.releasePageUrl('x"><script>'), `${links.repo}/releases/latest`);
  assert.match(U.API_LATEST, /^https:\/\/api\.github\.com\/repos\/bekuzba\/agent-hive\/releases\/latest$/);
});

const mkFetch = (json, ok = true, status = 200) => async () => ({ ok, status, json: async () => json });

test('mac (notify): новая версия → available и ссылка на релиз; та же → idle', async () => {
  let changes = 0;
  const u = new U.Updater({ mode: 'notify', currentVersion: '0.2.1', fetch: mkFetch({ tag_name: 'v0.3.0' }), onChange: () => changes++ });
  await u.check();
  assert.deepEqual(u.snapshot(), { mode: 'notify', status: 'available', version: '0.3.0' });
  assert.equal(u.downloadUrl(), `${links.repo}/releases/tag/v0.3.0`);
  assert.equal(u.install(), false);   // на mac ставить нечем
  assert.ok(changes >= 1);
  const same = new U.Updater({ mode: 'notify', currentVersion: '0.3.0', fetch: mkFetch({ tag_name: 'v0.3.0' }) });
  await same.check();
  assert.equal(same.snapshot().status, 'idle');
  assert.equal(same.downloadUrl(), null);
});

test('сбой сети или 403 не бросает, состояние error не показывается как обновление', async () => {
  const u = new U.Updater({ mode: 'notify', currentVersion: '0.2.1', fetch: mkFetch({}, false, 403) });
  await u.check();
  assert.equal(u.snapshot().status, 'idle');
  assert.equal(u.info.status, 'error');
  const u2 = new U.Updater({ mode: 'notify', currentVersion: '0.2.1', fetch: async () => { throw new Error('offline'); } });
  await u2.check();
  assert.equal(u2.info.status, 'error');
});

test('«Позже» скрывает плашку для этой версии', async () => {
  const u = new U.Updater({ mode: 'notify', currentVersion: '0.2.1', fetch: mkFetch({ tag_name: 'v0.3.0' }) });
  await u.check();
  u.dismiss();
  assert.equal(u.snapshot().status, 'idle');
});

test('переключатель «Проверять обновления» выключен — запросов нет', async () => {
  let calls = 0;
  const u = new U.Updater({ mode: 'notify', currentVersion: '0.2.1', isEnabled: () => false, fetch: async () => { calls++; return { ok: true, json: async () => ({ tag_name: 'v9.9.9' }) }; } });
  await u.check();
  assert.equal(calls, 0);
  assert.equal(u.info.status, 'idle');
});

test('mode off ничего не делает и не заводит таймеры', async () => {
  const u = new U.Updater({ mode: 'off', currentVersion: '0.2.1', fetch: async () => { throw new Error('no'); } });
  u.start();
  assert.equal(u.timers.length, 0);
  await u.check();
  assert.equal(u.info.status, 'idle');
});

function fakeAutoUpdater() {
  const au = new EventEmitter();
  au.checks = 0; au.installed = null;
  au.checkForUpdates = async () => { au.checks++; };
  au.quitAndInstall = (...a) => { au.installed = a; };
  return au;
}

test('Win/AppImage (auto): фоновая загрузка → ready → перезапуск ставит обновление', async () => {
  const au = fakeAutoUpdater();
  const u = new U.Updater({ mode: 'auto', currentVersion: '0.2.1', autoUpdater: () => au });
  await u.check();
  assert.equal(au.checks, 1);
  assert.equal(au.autoDownload, true);
  assert.equal(au.autoInstallOnAppQuit, true);   // если не нажали «Перезапустить», поставится при выходе
  au.emit('update-available', { version: '0.3.0' });
  assert.equal(u.snapshot().status, 'idle');       // качается, плашки ещё нет
  assert.equal(u.install(), false);
  au.emit('update-downloaded', { version: '0.3.0' });
  assert.deepEqual(u.snapshot(), { mode: 'auto', status: 'ready', version: '0.3.0' });
  assert.equal(u.downloadUrl(), null);
  assert.equal(u.install(), true);
  assert.deepEqual(au.installed, [false, true]);
  await u.check();                                 // пока ждём перезапуска, повторно не проверяем
  assert.equal(au.checks, 1);
});

test('auto: ошибка electron-updater после скачивания не стирает готовое обновление', async () => {
  const au = fakeAutoUpdater();
  const u = new U.Updater({ mode: 'auto', currentVersion: '0.2.1', autoUpdater: () => au });
  await u.check();
  au.emit('update-downloaded', { version: '0.3.0' });
  au.emit('error', new Error('x'));
  assert.equal(u.snapshot().status, 'ready');
});

test('настройка checkUpdates: включена по умолчанию, выключается и сохраняется', () => {
  assert.equal(config.DEFAULT_PREFS.checkUpdates, true);
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-upd-'));
  const p = { prefs: path.join(dir, 'prefs.json') };
  assert.equal(config.loadPrefs(p).checkUpdates, true);
  fs.writeFileSync(p.prefs, JSON.stringify({ checkUpdates: false }));
  assert.equal(config.loadPrefs(p).checkUpdates, false);
});

test('i18n: строки обновлений есть во всех 5 языках', () => {
  for (const lang of cwI18n.LANGS) {
    const { t } = cwI18n.create({}, lang);
    for (const k of ['update.ready', 'update.restart', 'update.available', 'update.download', 'update.later', 'set.checkUpdates', 'set.checkUpdatesHint', 'set.checkUpdatesHintAuto']) {
      assert.notEqual(t(k, { version: '0.3.0' }), k, `${lang}: ${k}`);
    }
    assert.match(t('update.ready', { version: '0.3.0' }), /0\.3\.0/);
  }
});

test('конфигурация сборки: GitHub как провайдер, релиз публикует latest*.yml и blockmap', () => {
  const pkg = require('../package.json');
  assert.deepEqual(pkg.build.publish, [{ provider: 'github', owner: 'bekuzba', repo: 'agent-hive' }]);
  assert.ok(pkg.dependencies['electron-updater']);
  const wf = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(wf, /app\/dist\/latest\*\.yml/);
  assert.match(wf, /app\/dist\/\*\.blockmap/);
});

test('ручная проверка: работает при выключенном тумблере и возвращает итог', async () => {
  const mk = (tag, ok = true) => new U.Updater({ mode: 'notify', currentVersion: '0.3.0', isEnabled: () => false, fetch: mkFetch({ tag_name: tag }, ok, ok ? 200 : 500) });
  assert.equal(await mk('v0.3.0').check(), 'off');            // фоновая проверка уважает тумблер
  assert.equal(await mk('v0.3.0').check(true), 'uptodate');
  assert.equal(await mk('v0.4.0').check(true), 'available');
  assert.equal(await mk('v0.4.0', false).check(true), 'error');
});
