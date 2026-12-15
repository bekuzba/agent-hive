'use strict';
// Linux: терминалы, дерево процессов, активация окна сессии (X11), диагностика среды.
// Только штатные утилиты (ps, wmctrl/xdotool, если стоят) — без нативных модулей.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { run, ancestors, firstExisting, launchScript, shQuote } = require('./common');

// argv: как запустить скрипт в новом окне терминала в папке cwd.
const TERMINALS = [
  { id: 'gnome-terminal', name: 'GNOME Terminal', bin: 'gnome-terminal', argv: (cwd, sh) => [`--working-directory=${cwd}`, '--', '/bin/sh', sh] },
  { id: 'konsole', name: 'Konsole', bin: 'konsole', argv: (cwd, sh) => ['--workdir', cwd, '-e', '/bin/sh', sh] },
  { id: 'kitty', name: 'kitty', bin: 'kitty', argv: (cwd, sh) => ['--directory', cwd, '/bin/sh', sh] },
  { id: 'alacritty', name: 'Alacritty', bin: 'alacritty', argv: (cwd, sh) => ['--working-directory', cwd, '-e', '/bin/sh', sh] },
  { id: 'xterm', name: 'xterm', bin: 'xterm', argv: (cwd, sh) => ['-e', '/bin/sh', sh] },
];

// ---------- среда ----------

// 'wayland' | 'x11' | 'unknown'. env можно подменить в тестах.
function sessionType(env = process.env) {
  const t = String(env.XDG_SESSION_TYPE || '').toLowerCase();
  if (t === 'wayland') return 'wayland';
  if (t === 'x11') return 'x11';
  if (env.WAYLAND_DISPLAY) return 'wayland';
  if (env.DISPLAY) return 'x11';
  return 'unknown';
}

// Каталоги из PATH (+ типичные места, которых может не быть в PATH приложения, запущенного из меню).
function binDirs(env = process.env) {
  const fromPath = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  return [...new Set([...fromPath, '/usr/bin', '/usr/local/bin', '/bin', '/snap/bin', '/var/lib/flatpak/exports/bin'])];
}

function which(name, env = process.env, fileExists) {
  return firstExisting(binDirs(env).map((d) => path.join(d, name)), fileExists);
}

// Статус утилит, нужных для «Открыть окно» на X11.
function toolsStatus(env = process.env, fileExists) {
  return { wmctrl: !!which('wmctrl', env, fileExists), xdotool: !!which('xdotool', env, fileExists) };
}

// Подсказки для интерфейса: что в этой среде ограничено. Только факты, тексты — в renderer.
function envHints(env = process.env, fileExists) {
  const session = sessionType(env);
  const tools = toolsStatus(env, fileExists);
  return {
    session,
    wayland: session === 'wayland',
    noWindowTools: session !== 'wayland' && !tools.wmctrl && !tools.xdotool,
    gnome: /gnome/i.test(String(env.XDG_CURRENT_DESKTOP || '')),
  };
}

async function detectTerminals() {
  return TERMINALS.filter((t) => which(t.bin)).map(({ id, name }) => ({ id, name }));
}

// ---------- запуск терминала ----------

// Установка Claude Code: показываем официальную команду и ждём Enter — ничего не ставится втихую.
function installScript(cwd, inst) {
  return [
    '#!/bin/bash',
    `cd ${shQuote(cwd)} || exit 1`,
    'clear',
    "echo 'Hive will run the official Claude Code installer:'",
    `printf '\n  %s\n\n' ${shQuote(inst.show)}`,
    "printf 'Press Enter to continue (close this window to cancel)... '",
    'read _answer',
    inst.run,
    "printf '\nDone. Open a new terminal window and run: claude --version\n\n'",
    'exec "${SHELL:-/bin/bash}" -l',
    '',
  ].join('\n');
}

function writeTempScript(cwd, prompt, claudePath, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-'));
  const file = path.join(dir, 'claude.sh');
  fs.writeFileSync(file, content || launchScript(cwd, prompt, claudePath, '/bin/bash'), { mode: 0o700 });
  setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }, 120000).unref();
  return file;
}

// Команда запуска (чистая функция, без запуска процессов): { file, args }.
function terminalCommand(id, cwd, scriptPath, binPath) {
  const t = TERMINALS.find((x) => x.id === id);
  if (!t) return null;
  return { file: binPath || t.bin, args: t.argv(cwd, scriptPath) };
}

function spawnDetached(file, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// opts.install = installCommand('sh'): вместо claude запускается установщик Claude Code.
async function launchTerminal(id, cwd, prompt, opts = {}) {
  const t = TERMINALS.find((x) => x.id === id) || TERMINALS.find((x) => which(x.bin));
  if (!t) throw new Error('[noTerminal] no supported terminal found');
  const bin = which(t.bin);
  if (!bin) throw new Error(`[terminal:${t.name}] not installed`);
  if (!fs.existsSync(cwd)) throw new Error(`[folder] folder not found: ${cwd}`);
  const claudePath = opts.install ? null : await findClaude().catch(() => null);
  const content = opts.install ? installScript(cwd, opts.install) : null;
  const cmd = terminalCommand(t.id, cwd, writeTempScript(cwd, prompt, claudePath, content), bin);
  try {
    await spawnDetached(cmd.file, cmd.args, cwd);
  } catch (e) {
    throw new Error(`[terminal:${t.name}] ${e.message}`);
  }
  return { terminal: t.id, claudePath };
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

// comm в Linux обрезан до 15 символов: gnome-terminal- (-server), поэтому сравниваем по началу.
const HOST_LABELS = [
  [/^gnome-terminal/i, 'GNOME Terminal', 'terminal'], [/^konsole$/i, 'Konsole', 'terminal'], [/^kitty$/i, 'kitty', 'terminal'],
  [/^alacritty$/i, 'Alacritty', 'terminal'], [/^xterm$/i, 'xterm', 'terminal'], [/^(wezterm|wezterm-gui)$/i, 'WezTerm', 'terminal'],
  [/^(xfce4-terminal|tilix|terminator|foot|ptyxis|ghostty|tmux.*)$/i, null, 'terminal'],
  [/^(code|code-insiders|codium)$/i, 'VS Code', 'vscode'], [/^cursor$/i, 'Cursor', 'vscode'], [/^windsurf$/i, 'Windsurf', 'vscode'],
  [/^(idea|pycharm|webstorm|goland|clion|rider|phpstorm|rubymine|datagrip|rustrover|studio|aqua|dataspell|fleet)/i, 'JetBrains', 'ide'],
];

function isJetBrainsTerminal(pid) {
  try {
    const env = fs.readFileSync(`/proc/${Number(pid)}/environ`, 'utf8');
    return /(?:^|\0)TERMINAL_EMULATOR=JetBrains-JediTerm(?:\0|$)/.test(env);
  } catch { return false; }
}

async function hostApp(pid, table) {
  const t = table || await processTable();
  const chain = ancestors(t, pid).slice(1);
  for (const p of chain) {
    for (const [re, label, kind] of HOST_LABELS) if (re.test(p.name)) return { label: label || p.name, kind };
  }
  // Терминал JetBrains живёт внутри процесса java (comm = «java»), имя IDE по нему не узнать,
  // но встроенный терминал выставляет TERMINAL_EMULATOR=JetBrains-JediTerm.
  if (isJetBrainsTerminal(pid)) return { label: 'JetBrains', kind: 'ide' };
  return null;
}

// ---------- окно сессии (X11) ----------

// WINDOWID из окружения процесса (его выставляют xterm, kitty и др. на X11).
function windowIdOf(pid) {
  try {
    const env = fs.readFileSync(`/proc/${Number(pid)}/environ`, 'utf8');
    const m = /(?:^|\0)WINDOWID=(\d+)(?:\0|$)/.exec(env);
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

// Разбор `wmctrl -lp`: «0x04600003  0 1234  host Title» → [{ id, pid }].
function parseWmctrl(out) {
  const res = [];
  for (const line of String(out).split('\n')) {
    const m = /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s/i.exec(line);
    if (m) res.push({ id: m[1], pid: Number(m[3]) });
  }
  return res;
}

async function activateSession(pid, env = process.env) {
  if (sessionType(env) === 'wayland') {
    // Wayland не даёт приложению поднимать чужие окна — UI предложит открыть терминал.
    throw new Error('[wayland] raising other windows is not possible on Wayland');
  }
  const tools = toolsStatus(env);
  if (!tools.wmctrl && !tools.xdotool) throw new Error('[tools] wmctrl or xdotool is required');
  const activate = async (id) => {
    const hex = '0x' + Number(id).toString(16);
    if (tools.wmctrl) { const r = await run(which('wmctrl'), ['-i', '-a', hex]); if (r.ok) return true; }
    if (tools.xdotool) { const r = await run(which('xdotool'), ['windowactivate', String(Number(id))]); if (r.ok) return true; }
    return false;
  };
  const table = await processTable();
  const chain = ancestors(table, pid);
  for (const p of chain) {
    const wid = windowIdOf(p.pid);
    if (wid && await activate(wid)) return { ok: true, via: 'WINDOWID' };
  }
  if (tools.wmctrl) {
    const r = await run(which('wmctrl'), ['-lp']);
    const wins = parseWmctrl(r.stdout);
    for (const p of chain) {
      const w = wins.find((x) => x.pid === p.pid);
      if (w && await activate(parseInt(w.id, 16))) return { ok: true, via: 'pid' };
    }
  }
  if (tools.xdotool) {
    for (const p of chain) {
      const r = await run(which('xdotool'), ['search', '--pid', String(p.pid)]);
      const id = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean).pop();
      if (id && await activate(Number(id))) return { ok: true, via: 'xdotool' };
    }
  }
  throw new Error('[session] session window not found');
}

// ---------- claude ----------

function claudeCandidates() {
  const h = os.homedir();
  return [
    path.join(h, '.local', 'bin', 'claude'),
    path.join(h, '.claude', 'local', 'claude'),
    path.join(h, '.npm-global', 'bin', 'claude'),
    path.join(h, '.volta', 'bin', 'claude'),
    path.join(h, '.bun', 'bin', 'claude'),
    '/usr/local/bin/claude',
    '/usr/bin/claude',
    '/home/linuxbrew/.linuxbrew/bin/claude',
  ];
}

async function findClaude() {
  const known = firstExisting(claudeCandidates());
  if (known) return known;
  const sh = process.env.SHELL || '/bin/bash';
  const r = await run(sh, ['-l', '-i', '-c', 'command -v claude'], { timeout: 6000 });
  const line = r.stdout.split('\n').map((s) => s.trim()).find((s) => path.isAbsolute(s) && /claude$/.test(s));
  return line || null;
}

// ---------- автозапуск (XDG) ----------

function autostartFile(home = os.homedir(), env = process.env) {
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart', 'hive.desktop');
}

// Строка Exec для .desktop: пробелы и спецсимволы — в двойных кавычках (спецификация Desktop Entry).
function desktopExec(execPath) {
  const q = String(execPath).replace(/(["`$\\])/g, '\\$1');
  return /[\s"'`$\\<>~|&;*?#()]/.test(execPath) ? `"${q}"` : q;
}

function autostartEntry(execPath) {
  return ['[Desktop Entry]', 'Type=Application', 'Name=Hive', 'Comment=Desktop companion for Claude Code',
    `Exec=${desktopExec(execPath)}`, 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n');
}

function getAutostart(file = autostartFile()) { return fs.existsSync(file); }

// execPath: AppImage (если запущены из него) или бинарник Electron/установленного приложения.
function setAutostart(enabled, execPath = process.env.APPIMAGE || process.execPath, file = autostartFile()) {
  if (enabled) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, autostartEntry(execPath));
  } else {
    try { fs.rmSync(file, { force: true }); } catch {}
  }
}

module.exports = {
  autostartFile, autostartEntry, getAutostart, setAutostart,
  TERMINALS, detectTerminals, launchTerminal, terminalCommand, launchScript, installScript,
  processTable, hostApp, isJetBrainsTerminal, activateSession, parseWmctrl, windowIdOf,
  sessionType, envHints, toolsStatus, which, findClaude, claudeCandidates,
};
