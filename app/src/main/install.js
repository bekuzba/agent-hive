'use strict';
// Установка Claude Code: официальные команды из https://code.claude.com/docs/en/setup (Native Install).
// Hive ничего не ставит сам: открывает терминал, показывает команду и ждёт Enter от пользователя.
const DOCS_URL = 'https://code.claude.com/docs/en/setup';

const COMMANDS = {
  sh: 'curl -fsSL https://claude.ai/install.sh | bash',                 // macOS, Linux, WSL
  powershell: 'irm https://claude.ai/install.ps1 | iex',                 // Windows PowerShell
  cmd: 'curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd', // Windows CMD
};

// shell: 'sh' | 'powershell' | 'cmd'. show — что видит пользователь (как в документации),
// run — что выполняет .bat (внутри пакетного файла install.cmd нужно вызывать через call).
function installCommand(shell) {
  const show = COMMANDS[shell];
  if (!show) throw new Error(`unknown shell: ${shell}`);
  const run = shell === 'cmd' ? show.replace('&& install.cmd', '&& call install.cmd') : show;
  return { shell, show, run };
}

// Какую оболочку использует выбранный терминал на этой платформе.
function shellFor(platform, terminalId) {
  if (platform === 'win32') return terminalId === 'cmd' ? 'cmd' : 'powershell';
  return 'sh';
}

module.exports = { DOCS_URL, COMMANDS, installCommand, shellFor };
