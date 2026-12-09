'use strict';
// Системное уведомление «Claude закончил» (DEV-29, SPEC §12.4, §14.5). Условия и тексты — чистые функции.
const path = require('path');

const MIN_WORK_MS = 30 * 1000;   // короче — не уведомляем
const ICON = path.join(__dirname, 'assets', 'icon.png');

// Показывать, только если панель закрыта, «Не беспокоить» выключено, настройка включена и задача шла ≥ 30 с.
function shouldNotifyDone({ panelOpen, dnd, notifyDone, durationMs }) {
  return !panelOpen && !dnd && !!notifyDone && Number.isFinite(durationMs) && durationMs >= MIN_WORK_MS;
}

// «4 мин 12 с» / «1 ч 5 мин»
function formatDuration(ms, t) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? t('notif.durationH', { h, m }) : t('notif.durationMS', { m, s });
}

const oneLine = (s, max) => {
  const x = String(s || '').replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x;
};

// { title, body } для new Notification
function doneContent({ t, cwd, prompt, durationMs }) {
  const name = path.basename(String(cwd || '').replace(/[\\/]+$/, '')) || 'Claude';
  const duration = formatDuration(durationMs, t);
  const p = oneLine(prompt, 80);
  return {
    title: t('notif.doneTitle', { name }),
    body: p ? t('notif.body', { prompt: p, duration }) : t('notif.bodyNoPrompt', { duration }),
  };
}

module.exports = { MIN_WORK_MS, ICON, shouldNotifyDone, formatDuration, doneContent };
