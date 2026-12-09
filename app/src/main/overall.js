'use strict';
// Сводное состояние виджета для значка трея и иконки: вопрос > работает > готово > простой (SPEC §14.1).
function overallState(snapshot) {
  const sessions = (snapshot && snapshot.sessions) || [];
  const count = (st) => sessions.filter((s) => s.state === st).length;
  const questions = ((snapshot && snapshot.questions) || []).length;
  const working = count('working');
  const done = count('done');
  const state = questions ? 'question' : working ? 'working' : done ? 'done' : 'idle';
  return { state, working, done, questions };
}

// «До завтра» — до ближайших 06:00 по местному времени.
function untilTomorrow(now = new Date()) {
  const d = new Date(now);
  d.setHours(6, 0, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

const iconHidden = (prefs, now = Date.now()) => prefs.hideUntil === -1 || prefs.hideUntil > now;

module.exports = { overallState, untilTomorrow, iconHidden };
