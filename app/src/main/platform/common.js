'use strict';
const { execFile } = require('child_process');

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), err });
    });
  });
}

// Подняться по дереву процессов: table — Map(pid -> {pid, ppid, name}).
function ancestors(table, pid, max = 64) {
  const chain = [];
  let cur = table.get(pid);
  const seen = new Set();
  while (cur && !seen.has(cur.pid) && chain.length < max) {
    chain.push(cur);
    seen.add(cur.pid);
    if (!cur.ppid || cur.ppid === cur.pid) break;
    cur = table.get(cur.ppid);
  }
  return chain;
}

// POSIX-shell: строка в одинарных кавычках.
function shQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

// PowerShell: строка в одинарных кавычках.
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

// Текст задачи для одной командной строки: без переводов строк.
function flattenPrompt(s) {
  return String(s || '').replace(/\r?\n/g, ' ').trim();
}

module.exports = { run, ancestors, shQuote, psQuote, flattenPrompt };
