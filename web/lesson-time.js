const moscow = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function minutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match || +match[1] > 23 || +match[2] > 59) return NaN;
  return +match[1] * 60 + +match[2];
}
export function isLessonCurrent(date, begin, end, now = new Date()) {
  if (!Number.isFinite(now.getTime())) return false;
  const parts = Object.fromEntries(moscow.formatToParts(now).map(p => [p.type, p.value]));
  if (date !== `${parts.year}-${parts.month}-${parts.day}`) return false;
  const start = minutes(begin), finish = minutes(end), time = +parts.hour * 60 + +parts.minute;
  return finish > start && time >= start && time < finish;
}

export function updateCurrentLessons(root, now = new Date()) {
  for (const card of root.querySelectorAll('.lesson[data-date]')) {
    const active = isLessonCurrent(card.dataset.date, card.dataset.begin, card.dataset.end, now);
    card.classList.toggle('is-current', active);
    if (active) card.setAttribute('aria-current', 'time'); else card.removeAttribute('aria-current');
    card.querySelector('.lesson-live').hidden = !active;
  }
}
