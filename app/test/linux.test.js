'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const linux = require('../src/main/platform/linux');

test('Linux: модуль грузится на любой платформе, интерфейс платформы полный', () => {
  for (const k of ['detectTerminals', 'launchTerminal', 'processTable', 'hostApp', 'activateSession', 'findClaude']) {
    assert.equal(typeof linux[k], 'function', k);
  }
});

test('Linux: sessionType по XDG_SESSION_TYPE, WAYLAND_DISPLAY, DISPLAY', () => {
  assert.equal(linux.sessionType({ XDG_SESSION_TYPE: 'wayland' }), 'wayland');
  assert.equal(linux.sessionType({ XDG_SESSION_TYPE: 'X11' }), 'x11');
  assert.equal(linux.sessionType({ WAYLAND_DISPLAY: 'wayland-0' }), 'wayland');
  assert.equal(linux.sessionType({ DISPLAY: ':0' }), 'x11');
  assert.equal(linux.sessionType({}), 'unknown');
});

test('Linux: команды запуска пяти терминалов (папка с пробелом и кавычкой)', () => {
  const cwd = "/home/me/my proj's";
  const sh = '/tmp/x/claude.sh';
  const cmd = (id) => linux.terminalCommand(id, cwd, sh, `/usr/bin/${id}`);
  assert.deepEqual(cmd('gnome-terminal'), { file: '/usr/bin/gnome-terminal', args: [`--working-directory=${cwd}`, '--', '/bin/sh', sh] });
  assert.deepEqual(cmd('konsole').args, ['--workdir', cwd, '-e', '/bin/sh', sh]);
  assert.deepEqual(cmd('kitty').args, ['--directory', cwd, '/bin/sh', sh]);
  assert.deepEqual(cmd('alacritty').args, ['--working-directory', cwd, '-e', '/bin/sh', sh]);
  assert.deepEqual(cmd('xterm').args, ['-e', '/bin/sh', sh]);
  assert.equal(linux.terminalCommand('nope', cwd, sh), null);
  assert.equal(linux.TERMINALS.length, 5);
});

test('Linux: which и envHints (подмена файловой системы)', { skip: process.platform === 'win32' }, () => {
  const env = { PATH: '/opt/bin', XDG_SESSION_TYPE: 'x11', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' };
  const exists = (f) => f === '/opt/bin/wmctrl';
  assert.equal(linux.which('wmctrl', env, exists), '/opt/bin/wmctrl');
  assert.equal(linux.which('xdotool', env, exists), null);
  assert.deepEqual(linux.envHints(env, exists), { session: 'x11', wayland: false, noWindowTools: false, gnome: true });
  const bare = linux.envHints({ PATH: '/nope', XDG_SESSION_TYPE: 'wayland' }, () => false);
  assert.equal(bare.wayland, true);
  assert.equal(bare.noWindowTools, false);   // на Wayland инструменты не нужны
  assert.equal(linux.envHints({ PATH: '/nope', DISPLAY: ':0' }, () => false).noWindowTools, true);
});

test('Linux: activateSession на Wayland отвечает [wayland], а не падает', async () => {
  await assert.rejects(linux.activateSession(1, { XDG_SESSION_TYPE: 'wayland' }), /^Error: \[wayland\]/);
});

test('Linux: разбор wmctrl -lp', () => {
  const out = '0x04600003  0 1234  host Terminal — bash\n0x05000007 -1 5678  host Hive\nмусор\n';
  assert.deepEqual(linux.parseWmctrl(out), [{ id: '0x04600003', pid: 1234 }, { id: '0x05000007', pid: 5678 }]);
});

test('Linux: автозапуск пишет корректный .desktop и удаляет его', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-auto-'));
  const file = linux.autostartFile(dir, {});
  assert.equal(file, path.join(dir, '.config', 'autostart', 'hive.desktop'));
  assert.equal(linux.getAutostart(file), false);
  linux.setAutostart(true, '/home/me/Apps/Hive 0.3.0.AppImage', file);
  assert.equal(linux.getAutostart(file), true);
  const txt = fs.readFileSync(file, 'utf8');
  assert.match(txt, /^\[Desktop Entry\]/);
  assert.match(txt, /^Exec="\/home\/me\/Apps\/Hive 0\.3\.0\.AppImage"$/m);
  linux.setAutostart(false, undefined, file);
  assert.equal(linux.getAutostart(file), false);
  assert.equal(linux.autostartFile('/h', { XDG_CONFIG_HOME: '/x' }), '/x/autostart/hive.desktop');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Linux: скрипт запуска выполняет claude "<текст>" в папке с пробелом', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-linux-'));
  const work = path.join(dir, 'my project');
  fs.mkdirSync(work);
  const fake = path.join(dir, 'claude');
  fs.writeFileSync(fake, `#!/bin/sh\npwd > "${dir}/out.txt"\nprintf '%s' "$1" >> "${dir}/out.txt"\n`, { mode: 0o755 });
  const prompt = `Почини "баг" в $HOME, \`rm\` и 'кавычки' \\ 100%`;
  const script = linux.launchScript(work, prompt, fake, '/bin/bash').replace(/^exec .*$/m, '').replace(/^clear$/m, '').replace(' -l -i -c', ' -c');
  const file = path.join(dir, 'run.sh');
  fs.writeFileSync(file, script, { mode: 0o755 });
  execFileSync('/bin/sh', [file], { env: { ...process.env, SHELL: '/bin/sh' } });
  const out = fs.readFileSync(path.join(dir, 'out.txt'), 'utf8');
  assert.ok([work, fs.realpathSync(work)].map((w) => `${w}\n${prompt}`).includes(out), out);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Linux: hostApp находит терминал и IDE вверх по дереву', async () => {
  const table = new Map([[1, { pid: 1, ppid: 0, name: 'systemd' }], [2, { pid: 2, ppid: 1, name: 'gnome-terminal-' }],
    [3, { pid: 3, ppid: 2, name: 'bash' }], [4, { pid: 4, ppid: 3, name: 'node' }], [5, { pid: 5, ppid: 1, name: 'bash' }]]);
  assert.deepEqual(await linux.hostApp(4, table), { label: 'GNOME Terminal', kind: 'terminal' });
  assert.equal(await linux.hostApp(5, table), null);
});

test('Linux: PhpStorm и Rider распознаются как JetBrains', async () => {
  const table = new Map([
    [3, { pid: 3, ppid: 2, name: 'claude' }], [2, { pid: 2, ppid: 1, name: 'phpstorm' }], [1, { pid: 1, ppid: 0, name: 'init' }],
  ]);
  assert.deepEqual(await linux.hostApp(3, table), { label: 'JetBrains', kind: 'ide' });
});

test('Linux: isJetBrainsTerminal без доступа к /proc возвращает false', () => {
  assert.equal(linux.isJetBrainsTerminal(999999999), false);
});
