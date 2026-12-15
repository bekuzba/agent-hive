'use strict';
// Мост renderer ↔ main. contextIsolation включён, в renderer нет Node.
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('widget', {
  getState: () => invoke('get-state'),
  onState: on('state'),
  onMode: on('mode'),
  onGotoTab: on('goto-tab'),
  expand: () => invoke('expand'),
  toggle: () => invoke('toggle'),
  collapse: () => invoke('collapse'),
  dragStart: () => invoke('drag-start'),
  dragEnd: () => invoke('drag-end'),
  resizeStart: (edge) => invoke('resize-start', edge),
  resizeEnd: () => invoke('resize-end'),
  setHold: (v) => invoke('set-hold', !!v),
  wantFocus: () => invoke('want-focus'),
  respond: (id, action, opt) => invoke('respond', id, action, opt),
  focusSession: (sessionId) => invoke('focus-session', sessionId),
  installHooks: () => invoke('hooks-install'),
  uninstallHooks: () => invoke('hooks-uninstall'),
  installCodex: () => invoke('codex-install'),
  uninstallCodex: () => invoke('codex-uninstall'),
  installUsage: () => invoke('usage-install'),
  uninstallUsage: () => invoke('usage-uninstall'),
  setPref: (k, v) => invoke('set-pref', k, v),
  teamPresets: (lang) => invoke('team-presets', lang),
  teamLoad: (o) => invoke('team-load', o),
  teamPlan: (c, o) => invoke('team-plan', c, o),
  teamApply: (c, o) => invoke('team-apply', c, o),
  pickFolder: () => invoke('pick-folder'),
  launch: (opts) => invoke('launch', opts),
  checkClaude: () => invoke('check-claude'),
  installClaude: (opts) => invoke('install-claude', opts),
  resetPosition: () => invoke('reset-position'),
  playSound: () => invoke('play-sound'),
  openLink: (key) => invoke('open-link', key),
  updateCheck: () => invoke('update-check'),
  updateInstall: () => invoke('update-install'),
  updateDownload: () => invoke('update-download'),
  updateDismiss: () => invoke('update-dismiss'),
  copyUsdt: () => invoke('copy-usdt'),
  setHotkey: (acc) => invoke('set-hotkey', acc),
  openNotifSettings: () => invoke('open-notif-settings'),
  quit: () => invoke('quit'),
});
