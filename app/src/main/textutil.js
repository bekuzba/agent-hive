'use strict';
// Разбор текста из хуков: команды Bash и prompt из UserPromptSubmit.
// Без зависимостей, покрыто тестами (test/state.test.js).

const str = (v) => (typeof v === 'string' ? v : '');

// ---------- Bash: пропуск ведущих присваиваний (B-03) ----------

// Внутри одинарных кавычек до закрывающей.
function scanSingle(src, i) {
  const j = src.indexOf("'", i);
  return j < 0 ? -1 : j + 1;
}

function scanBacktick(src, i) {
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') return i + 1;
    i++;
  }
  return -1;
}

function scanDouble(src, i) {
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '"') return i + 1;
    if (c === '$' && src[i + 1] === '(') { i = scanParen(src, i + 2); if (i < 0) return -1; continue; }
    if (c === '`') { i = scanBacktick(src, i + 1); if (i < 0) return -1; continue; }
    i++;
  }
  return -1;
}

// Внутри $( … ) до парной скобки; кавычки и вложенные скобки учитываются.
function scanParen(src, i) {
  let depth = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === "'") { i = scanSingle(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '"') { i = scanDouble(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '`') { i = scanBacktick(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i + 1;
    i++;
  }
  return -1;
}

// Слово оболочки (значение присваивания): до пробела или разделителя вне кавычек и скобок.
// Возвращает индекс конца или -1, если кавычки/скобки не закрыты.
function scanShellWord(src, i) {
  while (i < src.length) {
    const c = src[i];
    if (/[\s;&|<>()]/.test(c)) return i;
    if (c === '\\') { i += 2; continue; }
    if (c === "'") { i = scanSingle(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '"') { i = scanDouble(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '`') { i = scanBacktick(src, i + 1); if (i < 0) return -1; continue; }
    if (c === '$' && src[i + 1] === '(') { i = scanParen(src, i + 2); if (i < 0) return -1; continue; }
    if (c === '$' && src[i + 1] === '{') { const j = src.indexOf('}', i + 2); if (j < 0) return -1; i = j + 1; continue; }
    i++;
  }
  return i;
}

// `S=… ; TOK=$(node -e '…') ; export X=…; A=1 cmd` → `cmd`.
// Не разобралось или остались одни присваивания — команда как есть.
function skipAssignments(cmd) {
  const src = str(cmd);
  let i = 0;
  for (let guard = 0; guard < 100; guard++) {
    while (i < src.length && /[\s;]/.test(src[i])) i++;
    if (src.startsWith('&&', i)) { i += 2; continue; }
    const m = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.exec(src.slice(i));
    if (!m) break;
    const j = scanShellWord(src, i + m[0].length);
    if (j < 0) return src;
    i = j;
  }
  const rest = src.slice(i).trim();
  return rest || src;
}

// ---------- prompt: служебные обёртки (B-04) ----------

const SERVICE_BLOCKS = /<(system-reminder|local-command-[\w-]+|task-notification|command-message|command-stdout|command-stderr)\b[^>]*>[\s\S]*?<\/\1>/g;

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
}

// Возвращает { text, from } (from — имя сессии-отправителя) или null, если настоящего текста нет.
function cleanPrompt(raw) {
  let s = str(raw).trim();
  if (!s) return null;
  if (!s.startsWith('<')) return { text: s, from: null };

  // Сообщение от другой сессии Claude Code.
  const peer = /^<cross-session-message\b([^>]*)>([\s\S]*?)(?:<\/cross-session-message>|$)/.exec(s);
  if (peer) {
    const inner = cleanPrompt(peer[2]);
    if (!inner) return null;
    return { text: inner.text, from: attr(peer[1], 'from-name') || attr(peer[1], 'from') || '' };
  }

  // Слэш-команда: <command-name>/x</command-name> … <command-args>args</command-args>
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(s);
  if (name) {
    const args = ((/<command-args>([\s\S]*?)<\/command-args>/.exec(s) || [])[1] || '').trim();
    const n = name[1].trim();
    return { text: (n.startsWith('/') ? n : `/${n}`) + (args ? ` ${args}` : ''), from: null };
  }

  // Прочие служебные блоки в начале: вырезаем вместе с содержимым.
  for (let k = 0; k < 50; k++) {
    const m = /^<([a-z][\w-]*)\b[^>]*>/.exec(s);
    if (!m) break;
    const close = s.indexOf(`</${m[1]}>`);
    s = (close >= 0 ? s.slice(close + m[1].length + 3) : s.slice(m[0].length)).trim();
  }
  s = s.replace(SERVICE_BLOCKS, '').trim();
  return s ? { text: s, from: null } : null;
}

module.exports = { skipAssignments, scanShellWord, cleanPrompt };
