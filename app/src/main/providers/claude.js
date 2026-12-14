'use strict';
// Адаптер провайдера «Claude Code». Единственный источник правды о том, как Hive
// разговаривает с этим агентом: хуки, формат ответа на разрешение, файлы сессий, транскрипт.
// Остальной код берёт это через providers.get('claude'), чтобы позже добавить Codex и др.
const hooks = require('../hooks-installer');
const { decisionBody } = require('../server');
const { readSessionsAsync } = require('../sessions');
const { readLastReply } = require('../transcript');

module.exports = {
  id: 'claude',
  label: 'Claude Code',
  capabilities: { permissionAnswer: true, alwaysAllow: true, subagents: true, usageLimit: true, team: true },
  hooks: { status: hooks.status, install: hooks.install, uninstall: hooks.uninstall },
  permissionReply: decisionBody,
  sessions: { discover: readSessionsAsync },
  transcript: { lastReply: readLastReply },
};
