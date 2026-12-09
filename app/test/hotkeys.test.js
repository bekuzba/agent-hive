'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const hk = require('../src/renderer/hotkeys');

const ev = (o) => ({ code: '', key: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });

test('сочетание из события: модификатор обязателен, Shift один не годится', () => {
  assert.equal(hk.fromEvent(ev({ code: 'Space', ctrlKey: true, shiftKey: true }), 'darwin'), 'Control+Shift+Space');
  assert.equal(hk.fromEvent(ev({ code: 'KeyK', metaKey: true, altKey: true }), 'darwin'), 'Alt+Command+K');
  assert.equal(hk.fromEvent(ev({ code: 'KeyK', metaKey: true }), 'win32'), 'Super+K');
  assert.equal(hk.fromEvent(ev({ code: 'Space', shiftKey: true }), 'darwin'), null);
  assert.equal(hk.fromEvent(ev({ code: 'Space' }), 'darwin'), null);
  assert.equal(hk.fromEvent(ev({ code: 'ControlLeft', ctrlKey: true }), 'darwin'), null);
  assert.equal(hk.fromEvent(ev({ code: 'F5', ctrlKey: true }), 'win32'), 'Control+F5');
});

test('показ под платформу: ⌃⇧Space на macOS, Ctrl+Shift+Space на Windows', () => {
  assert.equal(hk.display(hk.DEFAULT, 'darwin'), '⌃⇧Space');
  assert.equal(hk.display(hk.DEFAULT, 'win32'), 'Ctrl+Shift+Space');
  assert.equal(hk.display('Alt+Command+K', 'darwin'), '⌥⌘K');
  assert.equal(hk.display('Control+Return', 'win32'), 'Ctrl+Enter');
  assert.equal(hk.hint('allow', 'darwin'), '⌘↵');
  assert.equal(hk.hint('deny', 'darwin'), '⌘⌫');
  assert.equal(hk.hint('terminal', 'win32'), 'Ctrl+O');
});

test('действия панели: ⌘ на macOS, Ctrl на Windows, модификаторы не путаются', () => {
  const k = (o) => hk.panelAction(ev(o), o.p);
  assert.equal(k({ p: 'darwin', metaKey: true, key: 'Enter' }), 'allow');
  assert.equal(k({ p: 'darwin', ctrlKey: true, key: 'Enter' }), null);
  assert.equal(k({ p: 'win32', ctrlKey: true, key: 'Enter' }), 'allow');
  assert.equal(k({ p: 'win32', metaKey: true, key: 'Enter' }), null);
  assert.equal(k({ p: 'darwin', metaKey: true, key: 'Backspace' }), 'deny');
  assert.equal(k({ p: 'win32', ctrlKey: true, key: 'o' }), 'terminal');
  assert.equal(k({ p: 'win32', ctrlKey: true, key: '2' }), 'tab-terminal');
  assert.equal(k({ p: 'darwin', metaKey: true, key: ',' }), 'tab-settings');
  assert.equal(k({ p: 'darwin', metaKey: true, shiftKey: true, key: 'Enter' }), null);
  assert.equal(k({ p: 'darwin', key: 'Enter' }), null);
});
