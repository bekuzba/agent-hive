'use strict';
// Сочетания клавиш (DEV-23, SPEC §12.2): разбор события в accelerator Electron и показ под платформу.
// Работает и в renderer (window.cwHotkeys), и в Node (тесты, main).
(function (root) {
  const DEFAULT = 'Control+Shift+Space';   // ⌃⇧Space / Ctrl+Shift+Space

  const NAMED = {
    Space: 'Space', Enter: 'Return', NumpadEnter: 'Return', Tab: 'Tab', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete',
    Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backquote: '`', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  };

  function keyName(code) {
    if (NAMED[code]) return NAMED[code];
    let m;
    if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
    if ((m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^F(\d{1,2})$/.exec(code)) && +m[1] >= 1 && +m[1] <= 24) return `F${m[1]}`;
    return null;
  }

  // e: { code, ctrlKey, altKey, shiftKey, metaKey } → 'Control+Shift+Space' или null (нет клавиши или нет модификатора кроме Shift)
  function fromEvent(e, platform) {
    const key = keyName(e.code);
    if (!key) return null;
    if (!(e.ctrlKey || e.altKey || e.metaKey)) return null;
    const parts = [];
    if (e.ctrlKey) parts.push('Control');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push(platform === 'darwin' ? 'Command' : 'Super');
    return [...parts, key].join('+');
  }

  const MAC = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘', Super: '⌘' };
  const WIN = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Command: 'Win', Super: 'Win' };
  const MAC_KEY = { Return: '↵', Up: '↑', Down: '↓', Left: '←', Right: '→', Delete: '⌦' };

  function display(acc, platform) {
    if (!acc) return '';
    const parts = String(acc).split('+');
    const key = parts.pop();
    if (platform === 'darwin') return parts.map((p) => MAC[p] || p).join('') + (MAC_KEY[key] || key);
    return [...parts.map((p) => WIN[p] || p), key === 'Return' ? 'Enter' : key].join('+');
  }

  // Модификатор «главной клавиши» панели: ⌘ на macOS, Ctrl на Windows/Linux.
  const isMod = (e, platform) => (platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey;

  // Действие панели по событию (для самого старого вопроса и вкладок) или null.
  function panelAction(e, platform) {
    if (!isMod(e, platform) || e.shiftKey) return null;
    switch (e.key) {
      case 'Enter': return 'allow';
      case 'Backspace': return 'deny';
      case 'o': case 'O': return 'terminal';
      case '1': return 'tab-status';
      case '2': return 'tab-terminal';
      case ',': return 'tab-settings';
      default: return null;
    }
  }

  const hint = (action, platform) => display(
    { allow: platform === 'darwin' ? 'Command+Return' : 'Control+Return', deny: platform === 'darwin' ? 'Command+⌫' : 'Control+Backspace', terminal: platform === 'darwin' ? 'Command+O' : 'Control+O' }[action], platform);

  const api = { DEFAULT, fromEvent, display, panelAction, hint, isMod };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.cwHotkeys = api;
})(typeof window !== 'undefined' ? window : globalThis);
