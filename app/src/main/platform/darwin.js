'use strict';
// macOS: терминалы, дерево процессов, активация окна сессии.
// Только штатные утилиты (ps, open, osascript) — без нативных модулей.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, ancestors, shQuote, flattenPrompt } = require('./common');

const TERMINALS = [
  { id: 'terminal', name: 'Terminal', apps: ['/System/Applications/Utilities/Terminal.app', '/Applications/Utilities/Terminal.app'] },
  { id: 'iterm2', name: 'iTerm2', apps: ['/Applications/iTerm.app', '~/Applications/iTerm.app'] },
  { id: 'warp', name: 'Warp', apps: ['/Applications/Warp.app', '~/Applications/Warp.app'] },
  { id: 'ghostty', name: 'Ghostty', apps: ['/Applications/Ghostty.app', '~/Applications/Ghostty.app'] },
];

const expand = (p) => p.replace(/^~/, os.homedir());

function appPath(t) {
  for (const a of t.apps) { const p = expand(a); if (fs.existsSync(p)) return p; }
  return null;
}

async function detectTerminals() {
  return TERMINALS.filter((t) => appPath(t)).map(({ id, name }) => ({ id, name }));
}

// Скрипт, который терминал выполнит в новом окне: cd в папку, claude "<текст>",
// затем интерактивная оболочка пользователя (чтобы окно не закрылось).
function launchScript(cwd, prompt) {
  const p = flattenPrompt(prompt);
  const claudeCmd = p ? `claude ${shQuote(p)}` : 'claude';
  return [
    '#!/bin/sh',
    `cd ${shQuote(cwd)} || exit 1`,
    'clear',
    'USER_SHELL="${SHELL:-/bin/zsh}"',
    // -l -i: подхватить PATH из профиля пользователя (claude обычно в ~/.local/bin и т.п.)
    `"$USER_SHELL" -l -i -c ${shQuote(claudeCmd)}`,
    'exec "$USER_SHELL" -l',
    '',
  ].join('\n');
}

function writeTempScript(cwd, prompt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-'));
  const file = path.join(dir, 'claude.command');
  fs.writeFileSync(file, launchScript(cwd, prompt), { mode: 0o700 });
  setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }, 120000).unref();
  return file;
}

function warpLaunchConfig(cwd, prompt) {
  const p = flattenPrompt(prompt);
  const cmd = p ? `claude ${shQuote(p)}` : 'claude';
  // YAML: значения в двойных кавычках с экранированием.
  const y = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  return [
    '---',
    'name: Hive',
    'windows:',
    '  - tabs:',
    '      - title: Claude',
    '        layout:',
    `          cwd: ${y(cwd)}`,
    '          commands:',
    `            - exec: ${y(cmd)}`,
    '',
  ].join('\n');
}

async function launchTerminal(id, cwd, prompt) {
  const t = TERMINALS.find((x) => x.id === id) || TERMINALS[0];
  const app = appPath(t);
  if (!app) throw new Error(`[terminal:${t.name}] not installed`);
  if (!fs.existsSync(cwd)) throw new Error(`[folder] folder not found: ${cwd}`);
  let r;
  switch (t.id) {
    case 'terminal':
    case 'iterm2': {
      // .command-файл открывается в новом окне без прав Automation.
      const script = writeTempScript(cwd, prompt);
      r = await run('open', ['-a', app, script]);
      break;
    }
    case 'ghostty': {
      const script = writeTempScript(cwd, prompt);
      r = await run('open', ['-na', app, '--args', `--working-directory=${cwd}`, '-e', script]);
      break;
    }
    case 'warp': {
      // Warp запускает команды через launch configuration + URI-схему.
      const dir = path.join(os.homedir(), '.warp', 'launch_configurations');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'claude-widget.yaml'), warpLaunchConfig(cwd, prompt));
      r = await run('open', ['warp://launch/claude-widget.yaml']);
      break;
    }
    default:
      throw new Error(`[terminal:${id}] unknown terminal`);
  }
  if (!r.ok) throw new Error(r.stderr.trim() || `[terminal:${t.name}] failed to open`);
  return { terminal: t.id };
}

// ---------- дерево процессов ----------

async function processTable() {
  const r = await run('ps', ['-axww', '-o', 'pid=,ppid=,comm=']);
  const table = new Map();
  for (const line of r.stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (m) table.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), name: m[3].trim() });
  }
  return table;
}

// Первое GUI-приложение вверх по дереву: путь к самому внешнему .app.
function guiOf(chain) {
  for (const p of chain) {
    const m = p.name.includes('.app/Contents/MacOS/') && /^(.*?\.app)\//.exec(p.name);
    if (m) return { pid: p.pid, bundle: m[1], appName: path.basename(m[1], '.app') };
  }
  return null;
}

const HOST_LABELS = [
  [/^Terminal$/i, 'Terminal', 'terminal'], [/^iTerm/i, 'iTerm2', 'terminal'], [/^Warp/i, 'Warp', 'terminal'],
  [/^Ghostty/i, 'Ghostty', 'terminal'], [/^(Visual Studio )?Code/i, 'VS Code', 'vscode'], [/^Cursor/i, 'Cursor', 'vscode'],
  [/^Windsurf/i, 'Windsurf', 'vscode'], [/^Claude$/i, 'Desktop', 'desktop'], [/^(IntelliJ|PyCharm|WebStorm|GoLand)/i, null, 'ide'],
];

async function hostApp(pid, table) {
  const t = table || await processTable();
  const gui = guiOf(ancestors(t, pid).slice(1));
  if (!gui) return null;
  for (const [re, label, kind] of HOST_LABELS) if (re.test(gui.appName)) return { label: label || gui.appName, kind, bundle: gui.bundle };
  return { label: gui.appName, kind: 'app', bundle: gui.bundle };
}

async function ttyOf(pid) {
  const r = await run('ps', ['-o', 'tty=', '-p', String(pid)]);
  const tty = r.stdout.trim();
  return tty && tty !== '??' ? `/dev/${tty}` : null;
}

// Выбрать вкладку по tty (Terminal/iTerm2). Требует разрешения Automation —
// при отказе просто активируем приложение.
function tabScript(appName, tty) {
  if (appName === 'Terminal') {
    return `tell application "Terminal"
  repeat with w in windows
    repeat with t in tabs of w
      if tty of t is "${tty}" then
        set selected of t to true
        set index of w to 1
      end if
    end repeat
  end repeat
  activate
end tell`;
  }
  if (/^iTerm/.test(appName)) {
    return `tell application "iTerm2"
  repeat with w in windows
    repeat with t in tabs of w
      repeat with s in sessions of t
        if tty of s is "${tty}" then
          select w
          tell t to select
          tell s to select
        end if
      end repeat
    end repeat
  end repeat
  activate
end tell`;
  }
  return null;
}

async function activateSession(pid) {
  const table = await processTable();
  const gui = guiOf(ancestors(table, pid).slice(1));
  if (!gui) throw new Error('[session] session window not found');
  const tty = await ttyOf(pid);
  const script = tty && /^\/dev\/ttys\d+$/.test(tty) ? tabScript(gui.appName, tty) : null;
  if (script) {
    const r = await run('osascript', ['-e', script]);
    if (r.ok) return { app: gui.appName, tab: true };
  }
  const r = await run('open', ['-a', gui.bundle]);
  if (!r.ok) throw new Error(r.stderr.trim() || 'could not activate window');
  return { app: gui.appName, tab: false };
}

module.exports = {
  TERMINALS, detectTerminals, launchTerminal, launchScript, warpLaunchConfig,
  processTable, guiOf, hostApp, activateSession,
};

// Есть ли claude в PATH оболочки пользователя (с профилем: ~/.zprofile, ~/.zshrc).
async function findClaude() {
  const sh = process.env.SHELL || '/bin/zsh';
  const r = await run(sh, ['-l', '-i', '-c', 'command -v claude'], { timeout: 6000 });
  const line = r.stdout.split('\n').map((s) => s.trim()).find((s) => /claude$/.test(s));
  return line || null;
}
module.exports.findClaude = findClaude;
