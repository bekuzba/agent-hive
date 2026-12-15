'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const usage = require('../src/main/usage-installer');
const hooks = require('../src/main/hooks-installer');
const { tmpClaude } = require('./helpers');

const write = (p, text) => { fs.mkdirSync(path.dirname(p.settings), { recursive: true }); fs.writeFileSync(p.settings, text); };
const read = (p) => fs.readFileSync(p.settings, 'utf8');

test('чужой statusLine: install → uninstall = исходный файл байт в байт, прежняя команда вызывается из нашей', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const original = JSON.stringify({ model: 'opus', statusLine: { type: 'command', command: 'echo foreign', padding: 1 } }, null, 2) + '\n';
  write(p, original);
  usage.install(p);
  const sl = JSON.parse(read(p)).statusLine;
  assert.ok(usage.isOurs(sl));
  assert.equal(sl.padding, 1);
  assert.ok(sl.command.includes('echo foreign'));
  assert.equal(usage.status(p).status, 'installed');
  usage.install(p); // повторная установка не вкладывает команды друг в друга
  assert.equal((JSON.parse(read(p)).statusLine.command.match(/echo foreign/g) || []).length, 1);
  usage.uninstall(p);
  assert.equal(read(p), original);
});

test('без statusLine: uninstall убирает ключ, хуки не затронуты', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  const original = JSON.stringify({ model: 'opus' }, null, 2) + '\n';
  write(p, original);
  hooks.install(p);
  usage.install(p);
  assert.equal(hooks.status(p).status, 'installed');
  usage.uninstall(p);
  assert.equal(JSON.parse(read(p)).statusLine, undefined);
  assert.equal(hooks.status(p).status, 'installed');
  hooks.uninstall(p);
  assert.equal(read(p), original);
});

test('битый JSON: файл не меняем', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  write(p, '{ nope');
  assert.throws(() => usage.install(p), /badjson/);
  assert.equal(read(p), '{ nope');
});

test('uninstall не трогает statusLine, который пользователь заменил после нас', (t) => {
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  write(p, '{}\n');
  usage.install(p);
  fs.writeFileSync(p.settings, JSON.stringify({ statusLine: { type: 'command', command: 'echo mine' } }));
  usage.uninstall(p);
  assert.equal(JSON.parse(read(p)).statusLine.command, 'echo mine');
});

test('команда: передаёт stdin прежней команде и не падает без виджета', (t) => {
  if (process.platform === 'win32') return t.skip('sh');
  const { p, cleanup } = tmpClaude(); t.after(cleanup);
  fs.mkdirSync(p.widget, { recursive: true });
  fs.writeFileSync(p.usageCurlrc, 'url = "http://127.0.0.1:9/usage"\nconnect-timeout = 1\nsilent\n');
  const out = execFileSync('sh', ['-c', usage.buildCommand(p, 'cat | tr a-z A-Z')], { input: '{"x":"abc"}' }).toString();
  assert.equal(out, '{"X":"ABC"}');
});

test('parseUsage / liveUsage', () => {
  const now = 1_000_000_000_000;
  const u = usage.parseUsage({ rate_limits: { five_hour: { used_percentage: 23.5, resets_at: now / 1000 + 600 }, seven_day: { used_percentage: 140, resets_at: now / 1000 - 5 } } }, now);
  assert.equal(u.fiveHour.pct, 23.5);
  assert.equal(u.sevenDay.pct, 100); // обрезано
  const live = usage.liveUsage(u, now);
  assert.ok(live.fiveHour);
  assert.equal(live.sevenDay, null); // окно уже сброшено
  assert.equal(usage.parseUsage({}), null);
  assert.equal(usage.parseUsage({ rate_limits: { five_hour: { used_percentage: 'x' } } }), null);
});
