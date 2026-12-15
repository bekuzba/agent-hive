'use strict';
// Все пути к файлам Claude Code и виджета. Тесты подменяют корень через
// переменную окружения CLAUDE_WIDGET_CLAUDE_DIR, чтобы не трогать настоящий ~/.claude.
const os = require('os');
const path = require('path');

function claudeDir() {
  return process.env.CLAUDE_WIDGET_CLAUDE_DIR
    || process.env.CLAUDE_CONFIG_DIR
    || path.join(os.homedir(), '.claude');
}

function paths(base = claudeDir()) {
  const widget = path.join(base, 'widget');
  return {
    claude: base,
    settings: path.join(base, 'settings.json'),
    sessions: path.join(base, 'sessions'),
    widget,
    config: path.join(widget, 'config.json'),         // порт + токен
    prefs: path.join(widget, 'prefs.json'),           // настройки виджета
    installState: path.join(widget, 'install-state.json'),
    eventCurlrc: path.join(widget, 'claude-widget-event.curlrc'),
    permissionCurlrc: path.join(widget, 'claude-widget-permission.curlrc'),
    usageCurlrc: path.join(widget, 'claude-widget-usage.curlrc'),
  };
}

module.exports = { claudeDir, paths };
