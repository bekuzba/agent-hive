'use strict';
// Windows: терминалы, дерево процессов, активация окна сессии.
// Только штатные средства (PowerShell, CIM, user32 через Add-Type) — без нативных модулей.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { run, ancestors, psQuote, flattenPrompt, firstExisting } = require('./common');

const TERMINALS = [
  { id: 'wt', name: 'Windows Terminal' },
  { id: 'powershell', name: 'PowerShell' },
  { id: 'cmd', name: 'cmd' },
];

function wtPath() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const p = path.join(local, 'Microsoft', 'WindowsApps', 'wt.exe');
  return fs.existsSync(p) ? p : null;
}

function systemExe(name) {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const candidates = name === 'powershell.exe'
    ? [path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')]
    : [path.join(root, 'System32', name)];
  return candidates.find((p) => fs.existsSync(p)) || name;
}

async function detectTerminals() {
  const out = [];
  if (wtPath()) out.push(TERMINALS[0]);
  out.push(TERMINALS[1], TERMINALS[2]); // PowerShell и cmd есть в любой Windows 10+
  return out;
}

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-widget-'));
  setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }, 120000).unref();
  return dir;
}

// PowerShell-скрипт: & claude '<текст>' в нужной папке; окно остаётся открытым (-NoExit).
function psScript(cwd, prompt, claudePath) {
  const p = flattenPrompt(prompt);
  const bin = claudePath ? psQuote(claudePath) : 'claude';
  return [
    `Set-Location -LiteralPath ${psQuote(cwd)}`,
    p ? `& ${bin} ${psQuote(p)}` : `& ${bin}`,
    '',
  ].join('\r\n');
}

// cmd: двойные кавычки внутри аргумента нельзя надёжно экранировать — заменяем на ',
// % удваиваем (в .bat-файле), спецсимволы внутри кавычек безопасны.
function cmdScript(cwd, prompt, claudePath) {
  const p = flattenPrompt(prompt).replace(/"/g, "'").replace(/%/g, '%%');
  return [
    '@echo off',
    'chcp 65001 >nul',
    `cd /d "${String(cwd).replace(/%/g, '%%')}"`,
    // call — чтобы .cmd-обёртка npm корректно отработала
    `${claudePath ? `call "${String(claudePath).replace(/%/g, '%%')}"` : 'claude'}${p ? ` "${p}"` : ''}`,
    '',
  ].join('\r\n');
}

// Установка Claude Code: показываем официальную команду и ждём Enter — ничего не ставится втихую.
function psInstallScript(cwd, inst) {
  return [
    `Set-Location -LiteralPath ${psQuote(cwd)}`,
    "Write-Host 'Hive will run the official Claude Code installer:'",
    `Write-Host ${psQuote('  ' + inst.show)}`,
    "Write-Host ''",
    "Read-Host 'Press Enter to continue (close this window to cancel)' | Out-Null",
    inst.run,
    "Write-Host ''",
    "Write-Host 'Done. Open a new terminal window and run: claude --version'",
    '',
  ].join('\r\n');
}

function cmdInstallScript(cwd, inst) {
  const echoLine = (s) => `echo ${s.replace(/[&|<>^%]/g, (c) => (c === '%' ? '%%' : '^' + c))}`;
  return [
    '@echo off',
    'chcp 65001 >nul',
    `cd /d "${String(cwd).replace(/%/g, '%%')}"`,
    'echo Hive will run the official Claude Code installer:',
    'echo.',
    echoLine('  ' + inst.show),
    'echo.',
    'echo Press any key to continue (close this window to cancel)',
    'pause >nul',
    inst.run,
    'echo.',
    'echo Done. Open a new terminal window and run: claude --version',
    '',
  ].join('\r\n');
}

function spawnDetached(file, args, cwd) {
  // Из GUI-процесса Electron прямой spawn консольной программы (detached + stdio:'ignore') консоль не создаёт,
  // а stdin=NUL заставляет powershell -NoExit сразу выйти: окно не появляется. `start` открывает настоящее окно.
  const q = (x) => `"${String(x).replace(/"/g, '')}"`;
  const line = `start "" ${[file, ...args].map(q).join(' ')}`;
  return new Promise((resolve, reject) => {
    const child = spawn(systemExe('cmd.exe'), ['/d', '/s', '/c', `"${line}"`], {
      cwd, detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
    });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// opts.install = installCommand(...): вместо claude запускается установщик Claude Code.
async function launchTerminal(id, cwd, prompt, opts = {}) {
  if (!fs.existsSync(cwd)) throw new Error(`[folder] folder not found: ${cwd}`);
  const inst = opts.install || null;
  const claudePath = inst ? null : await findClaude().catch(() => null);
  const dir = tempDir();
  const ps1 = path.join(dir, 'claude.ps1');
  // BOM — чтобы Windows PowerShell 5.1 прочитал кириллицу как UTF-8.
  fs.writeFileSync(ps1, '\uFEFF' + (inst && inst.shell !== 'cmd' ? psInstallScript(cwd, inst) : psScript(cwd, prompt, claudePath)), 'utf8');
  const psArgs = ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', ps1];
  switch (id) {
    case 'wt': {
      const wt = wtPath();
      if (!wt) throw new Error('[terminal:Windows Terminal] not installed');
      await spawnDetached(wt, ['-d', cwd, systemExe('powershell.exe'), ...psArgs], cwd);
      return { terminal: 'wt', claudePath };
    }
    case 'cmd': {
      const bat = path.join(dir, 'claude.bat');
      fs.writeFileSync(bat, inst ? cmdInstallScript(cwd, inst.shell === 'cmd' ? inst : require('../install').installCommand('cmd')) : cmdScript(cwd, prompt, claudePath), 'utf8');
      await spawnDetached(systemExe('cmd.exe'), ['/k', bat], cwd);
      return { terminal: 'cmd', claudePath };
    }
    case 'powershell':
    default:
      await spawnDetached(systemExe('powershell.exe'), psArgs, cwd);
      return { terminal: 'powershell', claudePath };
  }
}

// ---------- PowerShell helpers ----------

function encodePs(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function powershell(script, timeout = 10000) {
  return run(systemExe('powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePs(script)], { timeout });
}

async function processTable() {
  const r = await powershell('Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)" }');
  const table = new Map();
  for (const line of r.stdout.split(/\r?\n/)) {
    const [pid, ppid, name] = line.split('\t');
    if (pid && /^\d+$/.test(pid)) table.set(Number(pid), { pid: Number(pid), ppid: Number(ppid), name: (name || '').trim() });
  }
  return table;
}

// IDE от JetBrains: idea64.exe, pycharm64.exe, studio64.exe (Android Studio), fleet.exe и т.д.
const JETBRAINS_EXE = /^(idea|pycharm|webstorm|goland|clion|rider|phpstorm|rubymine|datagrip|rustrover|studio|aqua|dataspell|fleet)(64)?\.exe$/i;

const HOST_LABELS = [
  [/^WindowsTerminal\.exe$/i, 'Windows Terminal', 'terminal'], [/^Code\.exe$/i, 'VS Code', 'vscode'],
  [/^Cursor\.exe$/i, 'Cursor', 'vscode'], [/^Windsurf\.exe$/i, 'Windsurf', 'vscode'],
  [/^(pwsh|powershell)\.exe$/i, 'PowerShell', 'terminal'], [/^cmd\.exe$/i, 'cmd', 'terminal'],
  [JETBRAINS_EXE, 'JetBrains', 'ide'],
];

async function hostApp(pid, table) {
  const t = table || await processTable();
  const chain = ancestors(t, pid).slice(1);
  // Сначала «главные» хосты (IDE, Windows Terminal), затем оболочки: терминал внутри
  // JetBrains запускает powershell/cmd, и без этого сессия подписывалась бы «PowerShell».
  for (const [re, label, kind] of HOST_LABELS.slice(0, 4).concat([[JETBRAINS_EXE, 'JetBrains', 'ide']])) if (chain.some((p) => re.test(p.name))) return { label, kind };
  for (const p of chain) for (const [re, label, kind] of HOST_LABELS) if (re.test(p.name)) return { label, kind };
  return null;
}

// Поднимаемся от pid по родителям до процесса с видимым главным окном и выводим его вперёд.
// SetForegroundWindow ограничен политикой фокуса Windows — используем приём с Alt,
// AppActivate и, в крайнем случае, мигание кнопки в панели задач.
function activateScript(pid) {
  return `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class CwUser32 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool FlashWindow(IntPtr h, bool i);
}
"@
$cur = ${Number(pid)}
$h = [IntPtr]::Zero
for ($i = 0; $i -lt 32 -and $cur; $i++) {
  $p = Get-Process -Id $cur -ErrorAction SilentlyContinue
  if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) { $h = $p.MainWindowHandle; break }
  $ci = Get-CimInstance Win32_Process -Filter "ProcessId=$cur"
  if (-not $ci) { break }
  $cur = $ci.ParentProcessId
}
if ($h -eq [IntPtr]::Zero) { Write-Output 'NOWINDOW'; exit 2 }
if ([CwUser32]::IsIconic($h)) { [void][CwUser32]::ShowWindowAsync($h, 9) } else { [void][CwUser32]::ShowWindowAsync($h, 5) }
[CwUser32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
[CwUser32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
$ok = [CwUser32]::SetForegroundWindow($h)
if (-not $ok) { try { (New-Object -ComObject WScript.Shell).AppActivate([int]$cur) | Out-Null } catch {} ; [void][CwUser32]::FlashWindow($h, $true) }
Write-Output "OK $cur"
`;
}

async function activateSession(pid) {
  const r = await powershell(activateScript(pid), 15000);
  if (/NOWINDOW/.test(r.stdout)) throw new Error('[session] session window not found');
  if (!/OK/.test(r.stdout)) throw new Error(r.stderr.trim() || 'could not activate window');
  return { ok: true };
}

module.exports = {
  TERMINALS, detectTerminals, launchTerminal, psScript, cmdScript, psInstallScript, cmdInstallScript, activateScript,
  processTable, hostApp, activateSession, encodePs, HOST_LABELS,
};

// Типичные места установки claude: нативный установщик (.local\\bin), npm (%APPDATA%\\npm).
function claudeCandidates() {
  const h = os.homedir();
  const appData = process.env.APPDATA || path.join(h, 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
  return [
    path.join(h, '.local', 'bin', 'claude.exe'),
    path.join(h, '.claude', 'local', 'claude.exe'),
    path.join(appData, 'npm', 'claude.cmd'),
    path.join(local, 'Programs', 'claude', 'claude.exe'),
  ];
}

// Свежий PATH из реестра: процесс Hive получил свой PATH при запуске и не видит установок после него.
function parseRegPath(out, env = process.env) {
  const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(String(out || ''));
  if (!m) return [];
  const expanded = m[1].trim().replace(/%([^%]+)%/g, (all, k) => {
    const key = Object.keys(env).find((x) => x.toLowerCase() === k.toLowerCase());
    return key ? env[key] : all;
  });
  return expanded.split(';').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean);
}

async function registryPathDirs() {
  const keys = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'];
  const dirs = [];
  for (const k of keys) {
    const r = await run(systemExe('reg.exe'), ['query', k, '/v', 'Path'], { timeout: 3000 });
    if (r.ok) dirs.push(...parseRegPath(r.stdout));
  }
  return dirs;
}

function claudeInDirs(dirs, fileExists) {
  const names = ['claude.exe', 'claude.cmd', 'claude.bat'];
  return firstExisting(dirs.flatMap((d) => names.map((n) => path.join(d, n))), fileExists);
}

// Проверяется заново при каждом запуске и по «Проверить снова», кэша нет.
async function findClaude() {
  const known = firstExisting(claudeCandidates());
  if (known) return known;
  const fresh = claudeInDirs(await registryPathDirs().catch(() => []));
  if (fresh) return fresh;
  const r = await run(systemExe('where.exe'), ['claude'], { timeout: 3000 });
  if (!r.ok) return null;
  const lines = r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // .exe/.cmd/.bat предпочтительнее: where может вернуть и «голый» shell-скрипт npm без расширения.
  return lines.find((l) => /\.(exe|cmd|bat)$/i.test(l)) || lines[0] || null;
}
module.exports.findClaude = findClaude;
module.exports.claudeCandidates = claudeCandidates;
module.exports.parseRegPath = parseRegPath;
module.exports.claudeInDirs = claudeInDirs;
