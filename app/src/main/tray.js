'use strict';
// Значок в трее / строке меню (DEV-24, SPEC §12.3, §14.1–14.2).
const path = require('path');
const { iconHidden } = require('./overall');

const ASSETS = path.join(__dirname, 'assets', 'tray');
const STATES = ['idle', 'working', 'question', 'done'];

// Путь к картинке состояния: macOS — template (Electron сам берёт @2x), Windows — .ico (16+32), Linux — png 32.
function trayImagePath(state, platform = process.platform) {
  const s = STATES.includes(state) ? state : 'idle';
  if (platform === 'darwin') return path.join(ASSETS, `tray-${s}Template.png`);
  if (platform === 'linux') return path.join(ASSETS, `tray-${s}-32.png`);   // трей Linux (SNI/AppIndicator) не читает .ico
  return path.join(ASSETS, `tray-${s}.ico`);
}

// Шаблон меню (чистая функция — тестируется без Electron). deps: { t, prefs, now, on: {open, dnd, hide(ms|-1), show, settings, quit} }
function buildMenuTemplate({ t, prefs, now = Date.now(), on, done = [] }) {
  const hidden = iconHidden(prefs, now);
  const hideItems = hidden
    ? [{ label: t('tray.showIcon'), click: on.show }]
    : [{
      label: t('tray.hideIcon'),
      submenu: [
        { label: t('tray.hide1h'), click: () => on.hide('1h') },
        { label: t('tray.hideTomorrow'), click: () => on.hide('tomorrow') },
        { label: t('tray.hideForever'), click: () => on.hide('forever') },
      ],
    }];
  const doneItems = done.slice(0, 3).map((d) => ({
    label: d.prompt ? t('tray.doneWithPrompt', { name: d.name, prompt: d.prompt.length > 40 ? `${d.prompt.slice(0, 39)}…` : d.prompt }) : t('tray.done', { name: d.name }),
    click: () => on.focus(d.sessionId),
  }));
  return [
    ...(doneItems.length ? [...doneItems, { type: 'separator' }] : []),
    { label: t('tray.openPanel'), click: on.open },
    { label: t('tray.dnd'), type: 'checkbox', checked: !!prefs.dnd, click: on.dnd },
    ...hideItems,
    { type: 'separator' },
    { label: t('tray.settings'), click: on.settings },
    { label: t('tray.quit'), click: on.quit },
  ];
}

module.exports = { STATES, trayImagePath, buildMenuTemplate };
