'use strict';
// Автообновление (0.3.0). Источник — GitHub Releases.
//   auto   — Windows (NSIS) и Linux (AppImage): electron-updater проверяет, качает в фоне, ставит при перезапуске.
//   notify — macOS (сборка без подписи, Squirrel.Mac не установит) и Linux .deb: только узнаём, что есть новая версия,
//            и предлагаем открыть страницу релиза.
// Чистые функции (сравнение версий, выбор режима, разбор ответа GitHub) отделены от класса, чтобы их можно было тестировать.
const links = require('./links');

const FIRST_CHECK_MS = 30 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const API_LATEST = `https://api.github.com/repos/${links.repo.replace('https://github.com/', '')}/releases/latest`;

// 'v0.3.0' → '0.3.0'; всё, что не похоже на semver, → null
function cleanVersion(v) {
  const s = String(v == null ? '' : v).trim().replace(/^v/i, '');
  return VERSION_RE.test(s) ? s : null;
}

// 1 если a новее b, -1 если старее, 0 если равны. Пререлиз (0.3.0-beta.1) старше релиза 0.3.0.
function compareVersions(a, b) {
  const pa = cleanVersion(a), pb = cleanVersion(b);
  if (!pa || !pb) return 0;
  const split = (s) => { const [core, pre] = s.split(/-(.+)/); return { n: core.split('.').map(Number), pre: pre || null }; };
  const x = split(pa), y = split(pb);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1;
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : x.pre < y.pre ? -1 : 0;
}

// 'auto' | 'notify' | 'off'. Установка на месте возможна только для NSIS и AppImage.
function updateMode({ platform, env = process.env, isPackaged = true }) {
  if (!isPackaged) return 'off';
  if (platform === 'win32') return 'auto';
  if (platform === 'linux') return env.APPIMAGE ? 'auto' : 'notify';
  if (platform === 'darwin') return 'notify';
  return 'off';
}

// Ответ GitHub `releases/latest` → { version } или null (черновики и пререлизы пропускаем).
function parseLatestRelease(json) {
  if (!json || typeof json !== 'object' || json.draft || json.prerelease) return null;
  const version = cleanVersion(json.tag_name);
  return version ? { version } : null;
}

// Страница релиза строим сами из проверенной версии, адрес из ответа не берём.
function releasePageUrl(version) {
  const v = cleanVersion(version);
  return v ? `${links.repo}/releases/tag/v${v}` : `${links.repo}/releases/latest`;
}

async function fetchLatest(fetchFn) {
  const res = await fetchFn(API_LATEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Hive-update-check' } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return parseLatestRelease(await res.json());
}

// Состояние для renderer: { mode, status: 'idle'|'available'|'downloading'|'ready'|'error', version, url }
class Updater {
  // deps: { mode, currentVersion, isEnabled(), onChange(), fetch, autoUpdater (для mode auto), timers }
  constructor(deps) {
    this.d = deps;
    this.mode = deps.mode;
    this.info = { status: 'idle', version: null };
    this.checking = false;
    this.dismissed = null;
    this.timers = [];
    this.wired = false;
  }

  snapshot() {
    const { status, version } = this.info;
    const visible = ['available', 'ready'].includes(status) && version !== this.dismissed;
    return { mode: this.mode, status: visible ? status : 'idle', version: visible ? version : null };
  }

  _set(info) { this.info = info; if (this.d.onChange) this.d.onChange(); }

  start() {
    if (this.mode === 'off') return;
    const first = setTimeout(() => this.check(), this.d.firstCheckMs != null ? this.d.firstCheckMs : FIRST_CHECK_MS);
    const every = setInterval(() => this.check(), this.d.checkEveryMs || CHECK_EVERY_MS);
    for (const t of [first, every]) if (t.unref) t.unref();
    this.timers.push(first, every);
  }

  stop() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } this.timers = []; }

  _wire(au) {
    if (this.wired) return;
    this.wired = true;
    au.autoDownload = true;
    au.autoInstallOnAppQuit = true;
    au.on('update-available', (i) => this._set({ status: 'downloading', version: cleanVersion(i && i.version) }));
    au.on('update-downloaded', (i) => this._set({ status: 'ready', version: cleanVersion(i && i.version) }));
    au.on('update-not-available', () => { if (this.info.status !== 'ready') this._set({ status: 'idle', version: null }); });
    au.on('error', () => { if (this.info.status !== 'ready') this._set({ status: 'error', version: null }); });
  }

  // Ничего не бросает: сеть может быть недоступна.
  // manual=true — нажата кнопка «Проверить»: тумблер не учитываем и возвращаем итог
  // ('uptodate' | 'available' | 'downloading' | 'ready' | 'error' | 'busy' | 'off').
  async check(manual = false) {
    if (this.mode === 'off') return 'off';
    if (this.checking) return 'busy';
    if (!manual && this.d.isEnabled && !this.d.isEnabled()) return 'off';
    if (['ready', 'downloading'].includes(this.info.status)) return manual ? this.info.status : 'busy';
    this.checking = true;
    try {
      if (this.mode === 'auto') {
        const au = this.d.autoUpdater();
        this._wire(au);
        await au.checkForUpdates();
      } else {
        const latest = await fetchLatest(this.d.fetch);
        if (latest && compareVersions(latest.version, this.d.currentVersion) > 0) this._set({ status: 'available', version: latest.version });
        else this._set({ status: 'idle', version: null });
      }
    } catch {
      if (this.info.status !== 'ready') this._set({ status: 'error', version: null });
    } finally { this.checking = false; }
    const st = this.info.status;
    return st === 'idle' ? 'uptodate' : st;
  }

  // «Перезапустить»: только когда обновление скачано
  install() {
    if (this.mode !== 'auto' || this.info.status !== 'ready') return false;
    this.d.autoUpdater().quitAndInstall(false, true);
    return true;
  }

  // «Скачать» (mac, .deb): адрес страницы релиза или null
  downloadUrl() {
    return this.mode === 'notify' && this.info.status === 'available' ? releasePageUrl(this.info.version) : null;
  }

  dismiss() { this.dismissed = this.info.version; if (this.d.onChange) this.d.onChange(); }
}

module.exports = { Updater, cleanVersion, compareVersions, updateMode, parseLatestRelease, releasePageUrl, fetchLatest, API_LATEST, FIRST_CHECK_MS, CHECK_EVERY_MS };
