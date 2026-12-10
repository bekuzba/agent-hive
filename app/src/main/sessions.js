'use strict';
// Чтение живых сессий из ~/.claude/sessions/<pid>.json.
// Файлы *.key и прочие игнорируем; живость — по pid (process.kill(pid, 0)
// работает и на macOS, и на Windows).
const fs = require('fs');
const path = require('path');

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // процесс есть, но чужой
  }
}

function toRow(s, name, alive) {
  if (!s || typeof s !== 'object') return null;
  const pid = Number(s.pid || parseInt(name, 10));
  if (!alive(pid)) return null;
  return {
    pid,
    sessionId: typeof s.sessionId === 'string' ? s.sessionId : null,
    cwd: typeof s.cwd === 'string' ? s.cwd : '',
    name: typeof s.name === 'string' ? s.name : '',
    status: s.status === 'busy' ? 'busy' : s.status === 'idle' ? 'idle' : (s.status || 'unknown'),
    entrypoint: typeof s.entrypoint === 'string' ? s.entrypoint : '',
    kind: s.kind || '',
    startedAt: Number(s.startedAt) || null,
    statusUpdatedAt: Number(s.statusUpdatedAt || s.updatedAt) || null,
  };
}

function readSessions(dir, alive = isPidAlive) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { continue; }
    const row = toRow(s, name, alive);
    if (row) out.push(row);
  }
  out.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return out;
}

// То же без блокировки главного потока: на Windows антивирус и сетевые диски могут тормозить
// синхронное чтение, а событийный цикл main держит и окна, и HTTP-приёмник хуков.
async function readSessionsAsync(dir, alive = isPidAlive) {
  const fsp = fs.promises;
  let names;
  try { names = await fsp.readdir(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    let s;
    try { s = JSON.parse(await fsp.readFile(path.join(dir, name), 'utf8')); } catch { continue; }
    const row = toRow(s, name, alive);
    if (row) out.push(row);
  }
  out.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return out;
}

module.exports = { readSessions, readSessionsAsync, isPidAlive };
