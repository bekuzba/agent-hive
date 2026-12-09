'use strict';
const fs = require('fs');
const path = require('path');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Атомарная запись: временный файл рядом + rename (на Windows rename заменяет файл).
function writeAtomic(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, mode ? { mode } : undefined);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
  if (mode) { try { fs.chmodSync(file, mode); } catch {} }
}

function writeJson(file, obj, mode) {
  writeAtomic(file, JSON.stringify(obj, null, 2) + '\n', mode);
}

module.exports = { readJson, writeAtomic, writeJson };
