'use strict';
// Установка и удаление хуков Hive в ~/.claude/settings.json.
//
// Принципы:
//  * чужие записи не трогаем; свои узнаём по маркеру MARKER в команде;
//  * перед первой записью — резервная копия settings.json в ~/.claude/widget/;
//  * запись атомарная, отступ и финальный перевод строки исходного файла сохраняются;
//  * uninstall убирает только свои записи и пустые контейнеры, которые создали мы,
//    поэтому install → uninstall возвращает файл как был;
//  * битый JSON — файл не меняем, бросаем ошибку для UI.
//
// Команда хука — однострочный curl в синтаксисе POSIX-shell. Claude Code на macOS
// выполняет её через sh, на Windows — через Git Bash, поэтому `|| true` и
// `/dev/null` работают на обеих платформах. Если виджет не запущен, curl
// завершается ошибкой соединения, а `|| true` гасит код возврата.
const fs = require('fs');
const path = require('path');
const { paths } = require('./paths');
const { readJson, writeJson, writeAtomic } = require('./fsutil');

const MARKER = 'claude-widget';

const EVENT_HOOKS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'Notification', 'Stop', 'SubagentStart', 'SubagentStop', 'SessionEnd',
];
const PERMISSION_HOOK = 'PermissionRequest';
const ALL_HOOKS = [...EVENT_HOOKS, PERMISSION_HOOK];
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest']);

const EVENT_TIMEOUT_S = 5;
const PERMISSION_TIMEOUT_S = 600;

// Путь в команде: прямые слэши (понимают и sh, и Git Bash, и curl.exe),
// в двойных кавычках с экранированием спецсимволов shell.
function shellPath(p) {
  const fwd = p.replace(/\\/g, '/');
  return '"' + fwd.replace(/(["$`\\])/g, '\\$1') + '"';
}

function buildCommands(p = paths()) {
  return {
    event: `curl -s -o /dev/null -K ${shellPath(p.eventCurlrc)} --data-binary @- || true`,
    permission: `curl -s -K ${shellPath(p.permissionCurlrc)} --data-binary @- || true`,
  };
}

function isOurHook(h) {
  return !!h && typeof h.command === 'string' && h.command.includes(MARKER);
}

function ourGroup(event, commands) {
  const isPerm = event === PERMISSION_HOOK;
  const group = {};
  if (TOOL_EVENTS.has(event)) group.matcher = '*';
  group.hooks = [{
    type: 'command',
    command: isPerm ? commands.permission : commands.event,
    timeout: isPerm ? PERMISSION_TIMEOUT_S : EVENT_TIMEOUT_S,
  }];
  return group;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

// Чистая функция: вернуть settings без наших хуков.
// keep — какие контейнеры существовали до установки и должны остаться даже пустыми.
function removeOurHooks(settings, keep = {}) {
  const out = clone(settings || {});
  const hooks = out.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return out;
  const keepEvents = new Set(keep.events || []);
  for (const event of Object.keys(hooks)) {
    const groups = hooks[event];
    if (!Array.isArray(groups)) continue;
    let touched = false;
    const kept = [];
    for (const g of groups) {
      if (!g || !Array.isArray(g.hooks) || !g.hooks.some(isOurHook)) { kept.push(g); continue; }
      touched = true;
      const rest = g.hooks.filter((h) => !isOurHook(h));
      if (rest.length) kept.push({ ...g, hooks: rest });
    }
    if (!touched) continue;
    if (kept.length || keepEvents.has(event)) hooks[event] = kept;
    else delete hooks[event];
  }
  if (Object.keys(hooks).length === 0 && !keep.hooksKey) delete out.hooks;
  return out;
}

// Чистая функция: добавить (или обновить) наши хуки, не трогая чужие.
function addOurHooks(settings, commands) {
  const out = removeOurHooks(settings, { events: Object.keys((settings && settings.hooks) || {}), hooksKey: true });
  if (!out.hooks || typeof out.hooks !== 'object' || Array.isArray(out.hooks)) out.hooks = {};
  for (const event of ALL_HOOKS) {
    if (!Array.isArray(out.hooks[event])) out.hooks[event] = [];
    out.hooks[event].push(ourGroup(event, commands));
  }
  return out;
}

function hooksStatusOf(settings, commands) {
  const hooks = (settings && settings.hooks) || {};
  let found = 0; let current = 0;
  for (const event of ALL_HOOKS) {
    const groups = Array.isArray(hooks[event]) ? hooks[event] : [];
    const ours = groups.flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : [])).filter(isOurHook);
    if (ours.length) found++;
    const want = event === PERMISSION_HOOK ? commands.permission : commands.event;
    if (ours.some((h) => h.command === want)) current++;
  }
  if (found === 0) return 'none';
  if (current === ALL_HOOKS.length) return 'installed';
  return 'partial';
}

// ---------- работа с файлом ----------

function detectFormat(text) {
  const m = /\n([ \t]+)\S/.exec(text);
  return { indent: m ? m[1] : 2, trailingNewline: text.endsWith('\n'), eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

function serialize(obj, fmt) {
  let s = JSON.stringify(obj, null, fmt.indent);
  if (fmt.eol === '\r\n') s = s.replace(/\n/g, '\r\n');
  return fmt.trailingNewline ? s + fmt.eol : s;
}

function readSettings(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, text: null, data: {} };
    throw e;
  }
  if (text.trim() === '') return { exists: true, text, data: {} };
  let data;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) {
    const line = (/line (\d+)/.exec(e.message) || [])[1] || (text.slice(0, Number((/position (\d+)/.exec(e.message) || [])[1]) || 0).split('\n').length);
    const err = new Error(`[badjson:${line}] settings.json is not valid JSON: ${e.message}`);
    err.code = 'EBADJSON';
    throw err;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const err = new Error('[badjson:1] settings.json: expected a JSON object');
    err.code = 'EBADJSON';
    throw err;
  }
  return { exists: true, text, data };
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function status(p = paths()) {
  try {
    const { data } = readSettings(p.settings);
    return { status: hooksStatusOf(data, buildCommands(p)), error: null };
  } catch (e) {
    return { status: 'error', error: e.message };
  }
}

function install(p = paths()) {
  const cur = readSettings(p.settings); // бросает EBADJSON — файл не трогаем
  const state = readJson(p.installState, {}) || {};
  fs.mkdirSync(p.widget, { recursive: true });

  // Резервная копия перед первой записью.
  if (!state.backupDone) {
    if (cur.exists) {
      const backup = path.join(p.widget, `settings.backup-${stamp()}.json`);
      fs.copyFileSync(p.settings, backup);
      state.backup = backup;
    } else {
      state.backup = null;
    }
    state.backupDone = true;
  }
  // Что было до нас — запоминаем, только если наших хуков ещё нет.
  if (hooksStatusOf(cur.data, buildCommands(p)) === 'none') {
    const h = cur.data.hooks;
    state.before = {
      fileExisted: cur.exists,
      hooksKey: Object.prototype.hasOwnProperty.call(cur.data, 'hooks'),
      events: h && typeof h === 'object' && !Array.isArray(h) ? Object.keys(h) : [],
    };
  }
  const next = addOurHooks(cur.data, buildCommands(p));
  const fmt = cur.exists && cur.text.trim() ? detectFormat(cur.text) : { indent: 2, trailingNewline: true, eol: '\n' };
  writeAtomic(p.settings, serialize(next, fmt));
  writeJson(p.installState, state);
  return { status: 'installed', backup: state.backup };
}

function uninstall(p = paths()) {
  const cur = readSettings(p.settings);
  if (!cur.exists) return { status: 'none' };
  const state = readJson(p.installState, {}) || {};
  const before = state.before || { fileExisted: true, hooksKey: false, events: [] };
  const next = removeOurHooks(cur.data, { events: before.events, hooksKey: before.hooksKey });
  if (!before.fileExisted && Object.keys(next).length === 0) {
    fs.unlinkSync(p.settings); // файла не было до установки — возвращаем как было
  } else {
    const fmt = cur.text.trim() ? detectFormat(cur.text) : { indent: 2, trailingNewline: true, eol: '\n' };
    writeAtomic(p.settings, serialize(next, fmt));
  }
  delete state.before;
  writeJson(p.installState, state);
  return { status: 'none' };
}

module.exports = {
  MARKER, ALL_HOOKS, EVENT_HOOKS, PERMISSION_HOOK, EVENT_TIMEOUT_S, PERMISSION_TIMEOUT_S,
  buildCommands, shellPath, addOurHooks, removeOurHooks, hooksStatusOf, isOurHook,
  install, uninstall, status, readSettings,
};
