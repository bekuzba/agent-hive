'use strict';
// Адаптер провайдера «Codex CLI» (OpenAI). Проверено на codex-cli 0.177.4 (macOS, 2026-12-14):
//  * хуки читаются из $CODEX_HOME/hooks.json (по умолчанию ~/.codex) в формате Claude Code;
//  * формат ответа PermissionRequest такой же, как у Claude (allow / deny + message);
//  * shell приходит как tool_name "Bash", правки файлов как "apply_patch";
//  * без подтверждения доверия Codex молча не запускает хуки (шаг /hooks, один раз у пользователя);
//  * «Да, и больше не спрашивать» не проверено, поэтому alwaysAllow выключен.
// Windows ещё не проверен: оболочка хука и пути могут отличаться.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { paths } = require('../paths');
const { readJson, writeJson, writeAtomic } = require('../fsutil');
const hooks = require('../hooks-installer');
const { decisionBody } = require('../server');

const PROVIDER_ID = 'codex';
const PROVIDER_HEADER = 'x-hive-provider';
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop'];
const PERMISSION = 'PermissionRequest';
const ALL = [...EVENTS, PERMISSION];

function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

function codexPaths(home = codexHome(), base = paths()) {
  return {
    home,
    hooksFile: path.join(home, 'hooks.json'),
    state: path.join(base.widget, 'codex-install-state.json'),
    widget: base.widget,
  };
}

// Те же curl-команды, что у Claude, плюс заголовок с именем провайдера: сервер пометит им событие.
function commands(base = paths()) {
  const c = hooks.buildCommands(base);
  const tag = ` -H "${PROVIDER_HEADER}: ${PROVIDER_ID}"`;
  return { event: c.event.replace(' -K ', `${tag} -K `), permission: c.permission.replace(' -K ', `${tag} -K `) };
}

function readHooksFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, data: {} };
    throw e;
  }
  if (!text.trim()) return { exists: true, data: {} };
  let data;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) {
    const err = new Error(`[badjson:1] hooks.json is not valid JSON: ${e.message}`);
    err.code = 'EBADJSON';
    throw err;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const err = new Error('[badjson:1] hooks.json: expected a JSON object');
    err.code = 'EBADJSON';
    throw err;
  }
  return { exists: true, data };
}

// Чистая функция: добавить наши хуки в содержимое hooks.json (чужие не трогаем).
function addHooks(data, cmds) {
  const out = hooks.removeOurHooks(data, { events: Object.keys((data && data.hooks) || {}), hooksKey: true });
  if (!out.hooks || typeof out.hooks !== 'object' || Array.isArray(out.hooks)) out.hooks = {};
  for (const ev of ALL) {
    if (!Array.isArray(out.hooks[ev])) out.hooks[ev] = [];
    const perm = ev === PERMISSION;
    out.hooks[ev].push({ hooks: [{
      type: 'command',
      command: perm ? cmds.permission : cmds.event,
      timeout: perm ? hooks.PERMISSION_TIMEOUT_S : hooks.EVENT_TIMEOUT_S,
    }] });
  }
  return out;
}

function statusOf(data, cmds) {
  const h = (data && data.hooks) || {};
  let found = 0; let current = 0;
  for (const ev of ALL) {
    const ours = (Array.isArray(h[ev]) ? h[ev] : []).flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : [])).filter(hooks.isOurHook);
    if (ours.length) found++;
    const want = ev === PERMISSION ? cmds.permission : cmds.event;
    if (ours.some((x) => x.command === want)) current++;
  }
  if (!found) return 'none';
  return current === ALL.length ? 'installed' : 'partial';
}

function status(base = paths(), home = codexHome()) {
  try {
    const cp = codexPaths(home, base);
    return { status: statusOf(readHooksFile(cp.hooksFile).data, commands(base)), error: null, trustNote: true };
  } catch (e) {
    return { status: 'error', error: e.message };
  }
}

function install(base = paths(), home = codexHome()) {
  const cp = codexPaths(home, base);
  const cur = readHooksFile(cp.hooksFile); // бросает EBADJSON — файл не трогаем
  const state = readJson(cp.state, {}) || {};
  fs.mkdirSync(cp.widget, { recursive: true });
  if (!state.backupDone) {
    if (cur.exists) {
      const backup = path.join(cp.widget, `codex-hooks.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.copyFileSync(cp.hooksFile, backup);
      state.backup = backup;
    } else state.backup = null;
    state.backupDone = true;
  }
  if (statusOf(cur.data, commands(base)) === 'none') state.fileExisted = cur.exists;
  writeAtomic(cp.hooksFile, JSON.stringify(addHooks(cur.data, commands(base)), null, 2) + '\n');
  writeJson(cp.state, state);
  // Codex не запускает хуки, пока пользователь не подтвердил их в /hooks: интерфейс должен об этом сказать.
  return { status: 'installed', backup: state.backup, needsTrust: true };
}

function uninstall(base = paths(), home = codexHome()) {
  const cp = codexPaths(home, base);
  const cur = readHooksFile(cp.hooksFile);
  if (!cur.exists) return { status: 'none' };
  const state = readJson(cp.state, {}) || {};
  const next = hooks.removeOurHooks(cur.data, { events: [], hooksKey: false });
  if (state.fileExisted === false && Object.keys(next).length === 0) fs.unlinkSync(cp.hooksFile);
  else writeAtomic(cp.hooksFile, JSON.stringify(next, null, 2) + '\n');
  delete state.fileExisted;
  writeJson(cp.state, state);
  return { status: 'none' };
}

// Событие Codex приводим к виду Claude: имена инструментов нужны карточкам и «текущему действию».
const TOOL_ALIASES = { apply_patch: 'Edit' };
function normalize(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload, provider: PROVIDER_ID };
  if (typeof out.tool_name === 'string' && TOOL_ALIASES[out.tool_name]) {
    out.tool_name = TOOL_ALIASES[out.tool_name];
    const cmd = out.tool_input && out.tool_input.command;
    const m = typeof cmd === 'string' ? /\*\*\* (?:Add|Update|Delete) File: (.+)/.exec(cmd) : null;
    out.tool_input = { file_path: m ? m[1].trim() : '' };
  }
  return out;
}

// Запуск в терминале: интерактивный codex в выбранной папке.
const launch = () => ({ cmd: 'codex', args: [] });

module.exports = {
  id: PROVIDER_ID,
  label: 'Codex CLI',
  PROVIDER_HEADER,
  capabilities: { permissionAnswer: true, alwaysAllow: false, subagents: true, usageLimit: false, team: false },
  hooks: { status, install, uninstall },
  permissionReply: (decision, message) => decisionBody(decision, message), // без updatedPermissions
  normalize,
  sessions: { discover: async () => [] }, // файлов с pid нет: сессии живут по событиям
  launch,
  // для тестов
  _internal: { addHooks, statusOf, commands, codexPaths },
};
