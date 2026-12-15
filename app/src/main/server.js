'use strict';
// Локальный HTTP-сервер для хуков Claude Code. Слушает только 127.0.0.1.
//   POST /event       — событие хука; отвечаем сразу пустым 200.
//   POST /usage       — JSON statusLine Claude Code (rate_limits); отвечаем пустым 200.
//   POST /permission  — PermissionRequest; держим запрос до решения:
//       allow / deny  — JSON hookSpecificOutput (формат из BRIEF);
//       passthrough   — пустой ответ 200: Claude Code спросит в терминале как обычно.
// Любая ошибка на стороне виджета превращается в passthrough — сервер никогда
// не должен ломать работу Claude.
const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const TOKEN_HEADER = 'x-claude-widget-token';
const NO_ANSWER_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const MAX_BODY = 2 * 1024 * 1024;

// updatedPermissions — массив записей ровно из permission_suggestions (DEV-22); без него — обычное «Да».
function decisionBody(decision, message, updatedPermissions) {
  if (decision === 'allow') {
    const d = { behavior: 'allow' };
    if (Array.isArray(updatedPermissions) && updatedPermissions.length) d.updatedPermissions = updatedPermissions;
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: d } });
  }
  if (decision === 'deny') {
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: message || 'Denied by the user in Hive' } } });
  }
  return '';
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

class HookServer extends EventEmitter {
  // opts: { token, port, getTimeoutMs(): number, isAnswering(): boolean }
  constructor(opts) {
    super();
    this.token = opts.token;
    this.wantPort = opts.port || 0;
    this.getTimeoutMs = opts.getTimeoutMs || (() => 120000);
    this.isAnswering = opts.isAnswering || (() => true);
    this.debug = !!opts.debug; // только для разработки: POST /debug
    this.pending = new Map(); // id -> { res, timer, payload }
    this.seq = 0;
    this.server = http.createServer((req, res) => this._handle(req, res));
    this.server.keepAliveTimeout = 1000;
  }

  listen() {
    const tryListen = (port) => new Promise((resolve, reject) => {
      const onErr = (e) => { this.server.off('listening', onOk); reject(e); };
      const onOk = () => { this.server.off('error', onErr); resolve(this.server.address().port); };
      this.server.once('error', onErr);
      this.server.once('listening', onOk);
      this.server.listen(port, '127.0.0.1');
    });
    return tryListen(this.wantPort).catch((e) => {
      if (this.wantPort && (e.code === 'EADDRINUSE' || e.code === 'EACCES')) return tryListen(0);
      throw e;
    }).then((port) => { this.port = port; return port; });
  }

  close() {
    for (const id of [...this.pending.keys()]) this.resolve(id, 'passthrough');
    return new Promise((r) => this.server.close(() => r()));
  }

  _reply(res, code, body = '') {
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Connection: 'close' });
    res.end(body);
  }

  _handle(req, res) {
    const url = (req.url || '').split('?')[0];
    const debug = this.debug && url === '/debug';
    if (req.method !== 'POST' || (url !== '/event' && url !== '/usage' && url !== '/permission' && !debug)) {
      return this._reply(res, 404);
    }
    if (!safeEqual(req.headers[TOKEN_HEADER], this.token)) {
      req.resume();
      return this._reply(res, 401);
    }
    const chunks = []; let size = 0; let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { aborted = true; this._reply(res, 413); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      let payload = null;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { payload = null; }
      const prov = String(req.headers['x-hive-provider'] || '');
      if (payload && typeof payload === 'object' && /^[a-z]{2,20}$/.test(prov)) payload.provider = prov;
      if (debug) { this.emit('debug', payload || {}, (body) => this._reply(res, 200, JSON.stringify(body))); return; }
      if (url === '/usage') {
        this._reply(res, 200);
        if (payload && typeof payload === 'object') this.emit('usage', payload);
        return;
      }
      if (url === '/event') {
        this._reply(res, 200);
        if (payload && typeof payload === 'object') this.emit('event', payload);
        return;
      }
      this._permission(payload, res);
    });
    req.on('error', () => {});
  }

  _permission(payload, res) {
    if (!payload || typeof payload !== 'object' || !this.isAnswering()) {
      return this._reply(res, 200); // passthrough
    }
    // Вопросы и план — не разрешение: «Да» из виджета пропустил бы вопрос без ответа.
    // Карточку-уведомление уже создал PreToolUse; отвечать надо в терминале.
    if (NO_ANSWER_TOOLS.has(payload.tool_name)) return this._reply(res, 200);
    const id = `p${++this.seq}`;
    const timeoutMs = Math.max(1000, this.getTimeoutMs());
    const timer = setTimeout(() => this.resolve(id, 'passthrough', null, 'timeout'), timeoutMs);
    const entry = { res, timer, payload, createdAt: Date.now(), expiresAt: Date.now() + timeoutMs };
    this.pending.set(id, entry);
    // Клиент закрыл соединение (ответили в терминале, Claude прервали, таймаут хука).
    res.on('close', () => {
      if (this.pending.get(id) === entry) {
        clearTimeout(timer);
        this.pending.delete(id);
        this.emit('permission-end', { id, decision: 'gone', reason: 'client-closed' });
      }
    });
    this.emit('permission', { id, payload, createdAt: entry.createdAt, expiresAt: entry.expiresAt });
  }

  // decision: 'allow' | 'deny' | 'passthrough'
  resolve(id, decision, message, reason = 'user', updatedPermissions) {
    const entry = this.pending.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    this._reply(entry.res, 200, decisionBody(decision, message, updatedPermissions));
    this.emit('permission-end', { id, decision, reason });
    return true;
  }

  // Исходная запись из permission_suggestions ожидающего запроса (для DEV-22).
  suggestionAt(id, index) {
    const e = this.pending.get(id);
    const arr = e && e.payload && e.payload.permission_suggestions;
    return Array.isArray(arr) ? arr[index] : undefined;
  }

  // Отпустить все висящие запросы (например, выключили «Отвечать на разрешения»).
  releaseAll(reason = 'disabled') {
    for (const id of [...this.pending.keys()]) this.resolve(id, 'passthrough', null, reason);
  }
}

module.exports = { HookServer, decisionBody, TOKEN_HEADER };
