'use strict';
// Платформенный слой: одинаковый интерфейс для macOS, Windows и Linux.
// Остальные ОС: код не падает, терминалы не находятся, активация недоступна.
const impl = process.platform === 'win32' ? require('./win32')
  : process.platform === 'darwin' ? require('./darwin')
  : process.platform === 'linux' ? require('./linux')
  : {
    detectTerminals: async () => [],
    findClaude: async () => null,
    launchTerminal: async () => { throw new Error('unsupported platform'); },
    processTable: async () => new Map(),
    hostApp: async () => null,
    activateSession: async () => { throw new Error('unsupported platform'); },
  };

module.exports = impl;
