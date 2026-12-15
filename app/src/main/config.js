'use strict';
// Конфигурация виджета в ~/.claude/widget/:
//   config.json  — порт и токен HTTP-сервера (0600)
//   prefs.json   — пользовательские настройки виджета
//   claude-widget-*.curlrc — конфиги curl для хуков: URL, токен, таймауты.
// В settings.json хуки ссылаются только на путь к .curlrc, поэтому смена порта
// не требует переустановки хуков, а токен не попадает в settings.json.
const crypto = require('crypto');
const fs = require('fs');
const { paths } = require('./paths');
const { readJson, writeJson, writeAtomic } = require('./fsutil');

const COLLAPSE_DELAYS = [500, 1000, 2000, 5000, 10000];
const EXPAND_DELAYS = [0, 150, 250, 400, 700];
const ICON_SIZES = ['s', 'm', 'l'];
const PANEL_SIZES = ['compact', 'normal', 'large'];
const OPEN_MODES = ['hover', 'click'];
const PERMISSION_MAX_WAIT_S = 590; // потолок ожидания; таймаут хука — 600 с

const DEFAULT_PREFS = {
  position: null,            // {x, y} свёрнутой иконки
  answerPermissions: true,   // отвечать на разрешения из виджета
  permissionTimeoutSec: 120, // сколько ждать ответа
  expandOnQuestion: true,    // раскрываться при вопросе
  defaultTerminal: null,     // id терминала
  openAtLogin: false,
  language: 'system',
  pinned: false,              // «Не сворачивать автоматически» = булавка
  collapseDelayMs: 1000,      // 500 / 1000 / 2000 / 5000 / 10000
  expandDelayMs: 250,         // 0 / 150 / 250 / 400 / 700
  dnd: false,                 // «Не беспокоить» (DEV-24)
  hideUntil: 0,               // иконка скрыта: 0 — нет, -1 — пока не включу, иначе метка времени (мс)
  checkUpdates: true,         // проверять обновления на GitHub Releases (0.3.0)
  notifyDone: true,           // уведомление «Claude закончил» (DEV-29)
  soundDone: true,            // звук «Claude закончил» (запасной путь DEV-29)
  soundOnQuestion: false,     // звук при вопросе (DEV-37)
  hotkey: 'Control+Shift+Space', // глобальное «открыть/закрыть панель»; '' — не назначено (DEV-23)
  hintsDismissed: [],         // закрытые подсказки Linux (D-21): wayland, tools, tray, compositor
  usageHintDismissed: false,  // подсказка «показать лимит плана» закрыта
  welcomeSeen: false,         // карточка первого запуска закрыта (DEV-27)
  openMode: 'hover',          // hover — раскрытие наведением; click — только кликом по иконке
  iconSize: 'm',              // s / m / l
  panelSize: 'normal',        // compact / normal / large
  panelCustom: null,         // {width, height} — размер, выбранный перетаскиванием края; null — по panelSize
          // 'system' | en | ru | es | zh-CN | ja
  recentDirs: [],            // папки, выбранные во вкладке «Терминал»
  lastDir: null,
};

function loadConfig(p = paths()) {
  const cfg = readJson(p.config, {}) || {};
  let changed = false;
  if (typeof cfg.token !== 'string' || cfg.token.length < 32) {
    cfg.token = crypto.randomBytes(24).toString('hex');
    changed = true;
  }
  if (!Number.isInteger(cfg.port) || cfg.port < 1024 || cfg.port > 65535) {
    cfg.port = 0; // сервер выберет свободный
  }
  if (changed) saveConfig(cfg, p);
  return cfg;
}

function saveConfig(cfg, p = paths()) {
  writeJson(p.config, { port: cfg.port, token: cfg.token }, 0o600);
}

function clampTimeout(s) {
  const n = Math.round(Number(s));
  if (!Number.isFinite(n)) return DEFAULT_PREFS.permissionTimeoutSec;
  return Math.min(PERMISSION_MAX_WAIT_S, Math.max(10, n));
}

const LINUX_HINTS = ['wayland', 'tools', 'tray', 'compositor'];

function loadPrefs(p = paths()) {
  const saved = readJson(p.prefs, {}) || {};
  const prefs = { ...DEFAULT_PREFS, ...saved };
  prefs.permissionTimeoutSec = clampTimeout(prefs.permissionTimeoutSec);
  if (!Array.isArray(prefs.recentDirs)) prefs.recentDirs = [];
  prefs.pinned = !!prefs.pinned;
  if (!COLLAPSE_DELAYS.includes(prefs.collapseDelayMs)) prefs.collapseDelayMs = DEFAULT_PREFS.collapseDelayMs;
  if (!EXPAND_DELAYS.includes(prefs.expandDelayMs)) prefs.expandDelayMs = DEFAULT_PREFS.expandDelayMs;
  if (!ICON_SIZES.includes(prefs.iconSize)) prefs.iconSize = DEFAULT_PREFS.iconSize;
  prefs.dnd = !!prefs.dnd;
  prefs.notifyDone = prefs.notifyDone !== false;
  prefs.checkUpdates = prefs.checkUpdates !== false;
  prefs.soundOnQuestion = !!prefs.soundOnQuestion;
  prefs.soundDone = prefs.soundDone !== false;
  prefs.welcomeSeen = !!prefs.welcomeSeen;
  prefs.usageHintDismissed = !!prefs.usageHintDismissed;
  prefs.hintsDismissed = Array.isArray(prefs.hintsDismissed) ? prefs.hintsDismissed.filter((k) => LINUX_HINTS.includes(k)) : [];
  if (typeof prefs.hotkey !== 'string' || prefs.hotkey.length > 60) prefs.hotkey = 'Control+Shift+Space';
  if (!Number.isFinite(prefs.hideUntil) || (prefs.hideUntil !== -1 && prefs.hideUntil < 0)) prefs.hideUntil = 0;
  if (!OPEN_MODES.includes(prefs.openMode)) prefs.openMode = DEFAULT_PREFS.openMode;
  if (!PANEL_SIZES.includes(prefs.panelSize)) prefs.panelSize = DEFAULT_PREFS.panelSize;
  const pc = prefs.panelCustom;
  prefs.panelCustom = pc && Number.isFinite(pc.width) && Number.isFinite(pc.height)
    ? { width: Math.min(Math.max(Math.round(pc.width), 300), 4000), height: Math.min(Math.max(Math.round(pc.height), 360), 4000) }
    : null;
  return prefs;
}

function savePrefs(prefs, p = paths()) {
  writeJson(p.prefs, prefs);
}

function curlrcText(url, token, maxTime, connectTimeout) {
  // Синтаксис файла конфигурации curl (-K). Значения в кавычках.
  return [
    '# Hive: generated, do not edit',
    `url = "${url}"`,
    `header = "X-Claude-Widget-Token: ${token}"`,
    'header = "Content-Type: application/json"',
    `max-time = ${maxTime}`,
    `connect-timeout = ${connectTimeout}`,
    'silent',
    '',
  ].join('\n');
}

function writeCurlrcs(port, token, p = paths()) {
  fs.mkdirSync(p.widget, { recursive: true });
  const base = `http://127.0.0.1:${port}`;
  writeAtomic(p.eventCurlrc, curlrcText(`${base}/event`, token, 2, 1), 0o600);
  writeAtomic(p.usageCurlrc, curlrcText(`${base}/usage`, token, 2, 1), 0o600);
  writeAtomic(p.permissionCurlrc,
    curlrcText(`${base}/permission`, token, PERMISSION_MAX_WAIT_S + 5, 1), 0o600);
}

module.exports = {
  LINUX_HINTS,
  COLLAPSE_DELAYS, EXPAND_DELAYS, ICON_SIZES, PANEL_SIZES, OPEN_MODES,
  DEFAULT_PREFS, PERMISSION_MAX_WAIT_S,
  loadConfig, saveConfig, loadPrefs, savePrefs, writeCurlrcs, clampTimeout, curlrcText,
};
