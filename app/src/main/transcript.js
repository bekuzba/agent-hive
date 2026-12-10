'use strict';
// Последний ответ Claude из транскрипта сессии (JSONL). Нужен, если хук Stop не прислал
// last_assistant_message (старые версии Claude Code). Читаем только хвост файла и только
// внутри каталога данных Claude: путь приходит из хука, ему нельзя доверять вслепую.
const fs = require('fs');
const path = require('path');

const TAIL_BYTES = 512 * 1024;
const REPLY_MAX = 6000;

// Текст ответа для показа: без лишних пустых строк, с ограничением длины.
function cleanReply(s) {
  const t = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > REPLY_MAX ? t.slice(0, REPLY_MAX - 1).trimEnd() + '…' : t;
}

// Путь допустим: абсолютный, *.jsonl, внутри claudeDir.
function isTranscriptPath(file, claudeDir) {
  if (typeof file !== 'string' || !file || !claudeDir || !path.isAbsolute(file) || !/\.jsonl$/i.test(file)) return false;
  const win = process.platform === 'win32';
  const norm = (p) => { const r = path.resolve(p); return win ? r.toLowerCase() : r; };
  const root = norm(claudeDir);
  const f = norm(file);
  return f.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

// Из строк JSONL берём последнее сообщение ассистента с текстовым блоком.
function lastAssistantText(jsonl) {
  const lines = String(jsonl).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }   // первая строка хвоста может быть оборвана
    if (!o || o.type !== 'assistant' || o.isSidechain === true) continue;
    const c = o.message && o.message.content;
    const text = typeof c === 'string' ? c
      : Array.isArray(c) ? c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n\n') : '';
    if (text.trim()) return cleanReply(text);
  }
  return '';
}

async function readLastReply(file, claudeDir) {
  if (!isTranscriptPath(file, claudeDir)) return '';
  let fh;
  try {
    fh = await fs.promises.open(file, 'r');
    const { size } = await fh.stat();
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    return lastAssistantText(buf.toString('utf8'));
  } catch { return ''; } finally { if (fh) await fh.close().catch(() => {}); }
}

module.exports = { cleanReply, isTranscriptPath, lastAssistantText, readLastReply, REPLY_MAX };
