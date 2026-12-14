'use strict';
// Показ лимита плана: подключаем statusLine Claude Code, который шлёт свой JSON
// (rate_limits.five_hour / seven_day) на 127.0.0.1/usage. Только по кнопке пользователя.
//
// Принципы те же, что у hooks-installer:
//  * statusLine в settings.json всего один, поэтому прежнюю команду пользователя запоминаем
//    (install-state.json → usagePrev) и вызываем из нашей: её вывод остаётся статус-строкой;
//  * свою запись узнаём по MARKER в команде; uninstall возвращает прежний statusLine как был;
//  * битый JSON — файл не меняем; запись атомарная, резервная копия — общая с хуками.
const fs = require('fs');
const path = require('path');
const { paths } = require('./paths');
const { readJson, writeJson, writeAtomic } = require('./fsutil');
const { MARKER, shellPath, readSettings } = require('./hooks-installer');

const clone = (o) => JSON.parse(JSON.stringify(o));
const isOurs = (sl) => !!sl && typeof sl === 'object' && typeof sl.command === 'string' && sl.command.includes(MARKER);

// stdin Claude Code читаем один раз, отправляем в виджет (ошибки гасим) и отдаём прежней команде.
function buildCommand(p = paths(), prevCommand = null) {
  const send = `curl -s -o /dev/null -K ${shellPath(p.usageCurlrc)} --data-binary @- || true`;
  let cmd = `i=$(cat); printf '%s' "$i" | ${send}`;
  if (prevCommand && String(prevCommand).trim()) cmd += `; printf '%s' "$i" | ( ${prevCommand} )`;
  return cmd;
}

function usageStatus(settings) {
  return isOurs(settings && settings.statusLine) ? 'installed' : 'none';
}

function status(p = paths()) {
  try { return { status: usageStatus(readSettings(p.settings).data), error: null }; } catch (e) { return { status: 'error', error: e.message }; }
}

function stamp() { return new Date().toISOString().replace(/[:.]/g, '-'); }
function detectFormat(text) {
  const m = /\n([ \t]+)\S/.exec(text);
  return { indent: m ? m[1] : 2, trailingNewline: text.endsWith('\n'), eol: text.includes('\r\n') ? '\r\n' : '\n' };
}
function serialize(obj, fmt) {
  let s = JSON.stringify(obj, null, fmt.indent);
  if (fmt.eol === '\r\n') s = s.replace(/\n/g, '\r\n');
  return fmt.trailingNewline ? s + fmt.eol : s;
}
const fmtOf = (cur) => (cur.exists && cur.text.trim() ? detectFormat(cur.text) : { indent: 2, trailingNewline: true, eol: '\n' });

function install(p = paths()) {
  const cur = readSettings(p.settings);
  const state = readJson(p.installState, {}) || {};
  fs.mkdirSync(p.widget, { recursive: true });
  if (!state.backupDone) {
    if (cur.exists) {
      const backup = path.join(p.widget, `settings.backup-${stamp()}.json`);
      fs.copyFileSync(p.settings, backup);
      state.backup = backup;
    } else state.backup = null;
    state.backupDone = true;
  }
  const next = clone(cur.data);
  const existing = next.statusLine;
  if (!isOurs(existing)) {
    // Запоминаем исходное состояние только до нашей первой установки.
    state.usagePrev = { had: Object.prototype.hasOwnProperty.call(next, 'statusLine'), value: existing === undefined ? null : clone(existing) };
  }
  const prev = state.usagePrev && state.usagePrev.value;
  const prevCommand = prev && typeof prev === 'object' && prev.type === 'command' && typeof prev.command === 'string' ? prev.command : null;
  const base = prev && typeof prev === 'object' && !Array.isArray(prev) ? prev : {};
  next.statusLine = { ...base, type: 'command', command: buildCommand(p, prevCommand) };
  writeAtomic(p.settings, serialize(next, fmtOf(cur)));
  writeJson(p.installState, state);
  return { status: 'installed', backup: state.backup };
}

function uninstall(p = paths()) {
  const cur = readSettings(p.settings);
  if (!cur.exists) return { status: 'none' };
  const state = readJson(p.installState, {}) || {};
  if (isOurs(cur.data.statusLine)) { // если пользователь уже заменил statusLine, не трогаем
    const next = clone(cur.data);
    const prev = state.usagePrev;
    if (prev && prev.had && prev.value !== null) next.statusLine = prev.value; else delete next.statusLine;
    writeAtomic(p.settings, serialize(next, fmtOf(cur)));
  }
  delete state.usagePrev;
  writeJson(p.installState, state);
  return { status: 'none' };
}

// rate_limits из JSON statusLine → { fiveHour, sevenDay, at } или null. Числа проверяем и обрезаем до 0..100.
function parseUsage(payload, now = Date.now()) {
  const rl = payload && payload.rate_limits;
  if (!rl || typeof rl !== 'object') return null;
  const win = (w) => {
    if (!w || typeof w !== 'object') return null;
    const pct = Number(w.used_percentage);
    if (!Number.isFinite(pct)) return null;
    const r = Number(w.resets_at);
    return { pct: Math.min(100, Math.max(0, pct)), resetsAt: Number.isFinite(r) && r > 0 ? r * 1000 : null };
  };
  const out = { fiveHour: win(rl.five_hour), sevenDay: win(rl.seven_day), at: now };
  return out.fiveHour || out.sevenDay ? out : null;
}

// Окно, у которого время сброса уже прошло, не показываем (цифра устарела).
function liveUsage(u, now = Date.now()) {
  if (!u) return null;
  const keep = (w) => (w && (!w.resetsAt || w.resetsAt > now) ? w : null);
  const out = { fiveHour: keep(u.fiveHour), sevenDay: keep(u.sevenDay), at: u.at };
  return out.fiveHour || out.sevenDay ? out : null;
}

module.exports = { buildCommand, install, uninstall, status, usageStatus, parseUsage, liveUsage, isOurs };
