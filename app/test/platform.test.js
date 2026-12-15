'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { shQuote, psQuote, ancestors } = require('../src/main/platform/common');
const darwin = require('../src/main/platform/darwin');
const win32 = require('../src/main/platform/win32');

const NASTY = `Почини "баг" в $HOME, \`rm\` и 'кавычки' \\ 100% & | ; ! *`;

test('shQuote: строка доходит до программы без изменений', { skip: process.platform === 'win32' }, () => {
  const out = execFileSync('/bin/sh', ['-c', `printf %s ${shQuote(NASTY)}`]).toString();
  assert.equal(out, NASTY);
});

test('macOS: скрипт запуска выполняет claude "<текст>" в нужной папке', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-launch-'));
  const work = path.join(dir, 'my project');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(work); fs.mkdirSync(bin);
  // Поддельный claude: записывает папку и аргументы.
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\npwd > "${dir}/out.txt"\nprintf '%s' "$1" >> "${dir}/out.txt"\n`, { mode: 0o755 });
  // Убираем финальный exec интерактивной оболочки и clear, оболочку берём простую.
  const script = darwin.launchScript(work, NASTY).replace(/^exec .*$/m, '').replace(/^clear$/m, '').replace(' -l -i -c', ' -c');   // -i в dash без tty падает
  const file = path.join(dir, 'run.sh');
  fs.writeFileSync(file, script, { mode: 0o755 });
  execFileSync('/bin/sh', [file], { env: { ...process.env, SHELL: '/bin/sh', PATH: `${bin}:/usr/bin:/bin`, ENV: '' } });
  const out = fs.readFileSync(path.join(dir, 'out.txt'), 'utf8');
  assert.ok([work, fs.realpathSync(work)].map((w) => `${w}\n${NASTY}`).includes(out), out);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('macOS: Warp launch config содержит папку и команду', () => {
  const y = darwin.warpLaunchConfig('/Users/me/my "proj"', 'сделай X');
  assert.match(y, /cwd: "\/Users\/me\/my \\"proj\\""/);
  assert.match(y, /exec: "claude 'сделай X'"/);
});

test('macOS: guiOf находит внешний .app по дереву процессов', () => {
  const table = new Map([
    [10, { pid: 10, ppid: 9, name: '/Users/me/.local/bin/claude' }],
    [9, { pid: 9, ppid: 8, name: '-zsh' }],
    [8, { pid: 8, ppid: 7, name: '/usr/bin/login' }],
    [7, { pid: 7, ppid: 1, name: '/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper' }],
    [1, { pid: 1, ppid: 0, name: '/sbin/launchd' }],
  ]);
  const gui = darwin.guiOf(ancestors(table, 10));
  assert.equal(gui.bundle, '/Applications/Visual Studio Code.app');
  assert.equal(gui.appName, 'Visual Studio Code');
});

test('macOS: определение установленных терминалов (Terminal есть всегда)', { skip: process.platform !== 'darwin' }, async () => {
  const list = await darwin.detectTerminals();
  assert.ok(list.some((t) => t.id === 'terminal'));
  for (const t of list) assert.ok(['terminal', 'iterm2', 'warp', 'ghostty'].includes(t.id));
});

test('macOS: hostApp для текущего процесса не падает', { skip: process.platform !== 'darwin' }, async () => {
  const table = await darwin.processTable();
  assert.ok(table.size > 10);
  assert.ok(table.has(process.pid));
  await darwin.hostApp(process.pid, table); // может быть null — главное без исключения
});

test('Windows: PowerShell-скрипт экранирует кавычки', () => {
  const s = win32.psScript("C:\\Users\\O'Brien\\proj", "it's ok");
  assert.match(s, /Set-Location -LiteralPath 'C:\\Users\\O''Brien\\proj'/);
  assert.match(s, /& claude 'it''s ok'/);
});

test('Windows: cmd-скрипт — без двойных кавычек в тексте, % удвоены', () => {
  const s = win32.cmdScript('C:\\p', 'say "hi" 100%');
  assert.match(s, /cd \/d "C:\\p"/);
  assert.match(s, /claude "say 'hi' 100%%"/);
});

test('Windows: скрипт активации ищет окно вверх по дереву процессов', () => {
  const s = win32.activateScript(4242);
  assert.match(s, /\$cur = 4242/);
  assert.match(s, /MainWindowHandle/);
  assert.match(s, /SetForegroundWindow/);
  assert.equal(Buffer.from(win32.encodePs('x'), 'base64').toString('utf16le'), 'x');
});

test('Windows: hostApp различает Windows Terminal и VS Code', async () => {
  const table = new Map([
    [5, { pid: 5, ppid: 4, name: 'claude.exe' }],
    [4, { pid: 4, ppid: 3, name: 'pwsh.exe' }],
    [3, { pid: 3, ppid: 2, name: 'WindowsTerminal.exe' }],
    [2, { pid: 2, ppid: 0, name: 'explorer.exe' }],
  ]);
  assert.equal((await win32.hostApp(5, table)).label, 'Windows Terminal');
  table.set(3, { pid: 3, ppid: 2, name: 'Code.exe' });
  assert.equal((await win32.hostApp(5, table)).label, 'VS Code');
  assert.equal(psQuote("a'b"), "'a''b'");
});

test('Windows: терминал внутри JetBrains определяется как IDE, а не PowerShell', async () => {
  for (const exe of ['idea64.exe', 'phpstorm64.exe', 'studio64.exe', 'rider64.exe']) {
    const table = new Map([
      [5, { pid: 5, ppid: 4, name: 'claude.exe' }],
      [4, { pid: 4, ppid: 3, name: 'powershell.exe' }],
      [3, { pid: 3, ppid: 2, name: exe }],
      [2, { pid: 2, ppid: 0, name: 'explorer.exe' }],
    ]);
    assert.deepEqual(await win32.hostApp(5, table), { label: 'JetBrains', kind: 'ide' }, exe);
  }
});

test('Windows: % в пути папки удваивается в .bat', () => {
  assert.match(win32.cmdScript('C:\\100%\\p', ''), /cd \/d "C:\\100%%\\p"/);
});

test('Windows: при process.platform = win32 загружается win32-реализация без ошибок', () => {
  const desc = Object.getOwnPropertyDescriptor(process, 'platform');
  const idx = require.resolve('../src/main/platform');
  delete require.cache[idx];
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    const impl = require('../src/main/platform');
    assert.equal(impl, win32);
    for (const fn of ['detectTerminals', 'launchTerminal', 'processTable', 'hostApp', 'activateSession', 'findClaude']) {
      assert.equal(typeof impl[fn], 'function', fn);
    }
  } finally {
    Object.defineProperty(process, 'platform', desc);
    delete require.cache[idx];
  }
});

test('Windows: команда хука — пути с прямыми слэшами в кавычках', () => {
  const { buildCommands } = require('../src/main/hooks-installer');
  const c = buildCommands({ eventCurlrc: 'C:\\Users\\Анна Ли\\.claude\\widget\\claude-widget-event.curlrc', permissionCurlrc: 'C:\\Users\\Анна Ли\\.claude\\widget\\claude-widget-permission.curlrc' });
  assert.equal(c.event, 'curl -s -o /dev/null -K "C:/Users/Анна Ли/.claude/widget/claude-widget-event.curlrc" --data-binary @- || true');
  assert.match(c.permission, /^curl -s -K "C:\/Users\/Анна Ли\/\.claude\/widget\/claude-widget-permission\.curlrc" --data-binary @- \|\| true$/);
});

test('macOS: скрипт запуска использует абсолютный путь к claude (без PATH)', () => {
  const s = darwin.launchScript('/tmp/p', 'hi', "/Users/o'b/.local/bin/claude");
  assert.match(s, /\.local\/bin\/claude/);
  assert.match(darwin.warpLaunchConfig('/tmp', '', '/Users/me/.local/bin/claude'), /exec: "'\/Users\/me\/\.local\/bin\/claude'"/);
});

test('macOS: скрипт с абсолютным путём находит claude вне PATH', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-abs-'));
  const bin = path.join(dir, 'hidden bin');
  fs.mkdirSync(bin);
  const fake = path.join(bin, 'claude');
  fs.writeFileSync(fake, `#!/bin/sh\nprintf '%s' "$1" > "${dir}/out.txt"\n`, { mode: 0o755 });
  const script = darwin.launchScript(dir, 'ok', fake).replace(/^exec .*$/m, '').replace(/^clear$/m, '');
  const file = path.join(dir, 'run.sh');
  fs.writeFileSync(file, script, { mode: 0o755 });
  execFileSync('/bin/sh', [file], { env: { ...process.env, SHELL: '/bin/sh', PATH: '/usr/bin:/bin', ENV: '' } });
  assert.equal(fs.readFileSync(path.join(dir, 'out.txt'), 'utf8'), 'ok');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Windows: скрипты используют абсолютный путь к claude', () => {
  const exe = "C:\\Users\\O'B\\.local\\bin\\claude.exe";
  assert.match(win32.psScript('C:\\p', 'hi', exe), /& 'C:\\Users\\O''B\\\.local\\bin\\claude\.exe' 'hi'/);
  assert.match(win32.cmdScript('C:\\p', 'hi', 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd'), /call "C:\\Users\\me\\AppData\\Roaming\\npm\\claude\.cmd" "hi"/);
  assert.match(win32.cmdScript('C:\\p', '', exe), /call "[^"]*claude\.exe"\r?\n/);
});

test('firstExisting: берёт первый существующий кандидат', () => {
  const { firstExisting } = require('../src/main/platform/common');
  assert.equal(firstExisting(['/a', '/b', '/c'], (f) => f !== '/a'), '/b');
  assert.equal(firstExisting(['/a'], () => false), null);
});

test('claudeCandidates: включает ~/.local/bin', () => {
  assert.ok(darwin.claudeCandidates().includes(path.join(os.homedir(), '.local', 'bin', 'claude')));
  assert.ok(win32.claudeCandidates().some((c) => /\.local[\\/]bin[\\/]claude\.exe$/.test(c)));
});

// ---------- установка Claude Code ----------
const installer = require('../src/main/install');
const links = require('../src/main/links');

test('install: официальные команды из документации Claude Code', () => {
  assert.equal(installer.installCommand('sh').show, 'curl -fsSL https://claude.ai/install.sh | bash');
  assert.equal(installer.installCommand('powershell').show, 'irm https://claude.ai/install.ps1 | iex');
  assert.equal(installer.installCommand('cmd').show, 'curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd');
  assert.match(installer.installCommand('cmd').run, /&& call install\.cmd &&/);   // в .bat нужен call
  assert.throws(() => installer.installCommand('fish'));
  assert.match(installer.DOCS_URL, /^https:\/\/code\.claude\.com\//);
  assert.equal(links.claudeDocs, installer.DOCS_URL);
});

test('install: оболочка по терминалу и платформе', () => {
  assert.equal(installer.shellFor('darwin', 'terminal'), 'sh');
  assert.equal(installer.shellFor('linux', 'gnome-terminal'), 'sh');
  assert.equal(installer.shellFor('win32', 'wt'), 'powershell');
  assert.equal(installer.shellFor('win32', 'powershell'), 'powershell');
  assert.equal(installer.shellFor('win32', 'cmd'), 'cmd');
});

test('install: скрипты показывают команду и ждут Enter до запуска', () => {
  const sh = darwin.installScript('/Users/me/my proj', installer.installCommand('sh'));
  assert.ok(sh.indexOf('read _answer') > -1 && sh.indexOf('read _answer') < sh.indexOf('\ncurl -fsSL https://claude.ai/install.sh | bash\n'));
  assert.match(sh, /cd '\/Users\/me\/my proj'/);
  const ps = win32.psInstallScript('D:\\Youtube', installer.installCommand('powershell'));
  assert.ok(ps.indexOf('Read-Host') > -1 && ps.indexOf('Read-Host') < ps.indexOf('\r\nirm https://claude.ai/install.ps1 | iex\r\n'));
  const bat = win32.cmdInstallScript('D:\\Youtube', installer.installCommand('cmd'));
  assert.ok(bat.indexOf('pause') > -1 && bat.indexOf('pause') < bat.indexOf('call install.cmd'));
  assert.match(bat, /echo\s+curl -fsSL https:\/\/claude\.ai\/install\.cmd -o install\.cmd \^&\^& install\.cmd \^&\^& del install\.cmd/);
});

test('install: sh-скрипт реально проходит (поддельная команда), ждёт Enter', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-inst-'));
  const inst = { show: 'echo INSTALLING', run: `echo ran > '${dir}/ran.txt'` };
  const script = darwin.installScript(dir, inst).replace(/^clear$/m, '').replace(/^exec .*$/m, '');
  const file = path.join(dir, 'i.sh');
  fs.writeFileSync(file, script, { mode: 0o755 });
  const out = execFileSync('/bin/sh', [file], { input: '\n' }).toString();
  assert.match(out, /Press Enter/);
  assert.ok(fs.existsSync(path.join(dir, 'ran.txt')));
});

test('Windows: PATH из реестра разбирается с раскрытием %VAR%, claude ищется в этих папках', () => {
  const out = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;C:\\Tools;"D:\\My Bin"\r\n';
  const dirs = win32.parseRegPath(out, { USERPROFILE: 'C:\\Users\\me' });
  assert.deepEqual(dirs, ['C:\\Users\\me\\.local\\bin', 'C:\\Tools', 'D:\\My Bin']);
  assert.deepEqual(win32.parseRegPath('no path here'), []);
  const hit = win32.claudeInDirs(dirs, (f) => f === path.join('C:\\Tools', 'claude.cmd'));
  assert.equal(hit, path.join('C:\\Tools', 'claude.cmd'));
});
