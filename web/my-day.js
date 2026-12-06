export function lessonStamp(lesson, field = 'beginLesson') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lesson.date || '') || !/^\d{2}:\d{2}$/.test(lesson[field] || '')) return NaN;
  return Date.parse(`${lesson.date}T${lesson[field]}:00+03:00`);
}
export function dayLessons(lessons, date) {
  return lessons.filter(l => l.date === date)
    .sort((a, b) => lessonStamp(a) - lessonStamp(b));
}
export function dayComplete(lessons, now = Date.now()) {
  return lessons.length > 0 && lessons.every(l => {
    const start = lessonStamp(l), end = lessonStamp(l, 'endLesson');
    return end > start && end <= now;
  });
}

export function createMyDay({ root, request, navigate, openLesson, today }) {
  let group = '', data, revision = 0, loadedDate, loadedAt = 0, pending = false;
  const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
  function action(text, fn, cls = 'secondary') { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; }
  function render() {
    const focusIndex = [...root.querySelectorAll('button')].indexOf(document.activeElement);
    renderContent();
    if (focusIndex >= 0) root.querySelectorAll('button')[focusIndex]?.focus({ preventScroll: true });
  }
  function renderContent() {
    const header = el('div', '', 'my-day-header');
    header.append(el('h2', 'Мой день', 'my-day-title'));
    root.replaceChildren(header);
    if (!group) {
      root.append(el('p', 'Сохрани учебную группу, чтобы видеть здесь все пары на сегодня.', 'muted'), action('Выбрать группу', () => navigate('schedule'), 'primary')); return;
    }
    header.append(el('span', group, 'my-day-group'));
    if (!data) { root.append(el('p', 'Загружаем расписание на сегодня…', 'hint')); return; }
    if (data.error || !data.found) {
      root.append(el('p', data.error || 'Группа не найдена. Проверь её название в расписании.', 'hint'), action('Повторить', () => load()), action('Изменить группу', () => navigate('schedule'), 'text-button')); return;
    }
    const now = Date.now(), date = today(), lessons = dayLessons(data.lessons || [], date);
    if (dayComplete(lessons, now)) {
      const done = el('div', '', 'my-day-done');
      const mark = el('span', '✓', 'my-day-done-mark'); mark.setAttribute('aria-hidden', 'true');
      done.append(mark, el('h3', 'На сегодня всё'), el('p', 'Все пары закончились. Можно выдохнуть.', 'muted'));
      root.append(done, action('Посмотреть расписание за день', () => navigate('schedule', date), 'text-button'));
      return;
    }
    const featured = lessons.find(l => lessonStamp(l, 'endLesson') > now);
    const minutes = featured ? Math.max(1, Math.ceil((lessonStamp(featured) - now) / 60000)) : 0;
    const remaining = minutes < 60 ? `${minutes} мин` : `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ''}`;
    const title = !featured ? (lessons.length ? 'Расписание на сегодня' : 'Сегодня без пар') : lessonStamp(featured) <= now ? 'Сейчас идёт пара' : `До следующей пары ${remaining}`;
    root.append(el('p', new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00+03:00`)), 'my-day-date'));
    if (!featured) root.append(el('p', title, 'my-day-state'));
    const ordered = featured ? [featured, ...lessons.filter(l => l !== featured)] : lessons;
    let compactHeading = false;
    for (const lesson of ordered) {
      const start = lessonStamp(lesson), end = lessonStamp(lesson, 'endLesson');
      const active = start <= now && now < end, ended = end <= now;
      const card = el('article', '', 'my-day-lesson');
      const large = lesson === featured;
      if (!large && !compactHeading) { root.append(el('p', 'Остальные занятия', 'my-day-list-title')); compactHeading = true; }
      card.classList.add(large ? 'is-featured' : 'is-compact');
      if (active) { card.classList.add('is-current'); card.setAttribute('aria-current', 'time'); }
      if (large) card.append(el('p', title, 'my-day-state'));
      card.append(el('p', `${lesson.beginLesson}–${lesson.endLesson}`, 'my-day-time'));
      card.append(el('h3', lesson.discipline));
      if (lesson.subGroup) card.append(el('p', `Подгруппа ${lesson.subGroup}`, 'hint'));
      if (large) {
        card.append(el('p', [lesson.kindOfWork, lesson.lecturer].filter(Boolean).join(' · '), 'hint'),
          el('p', [lesson.auditorium && `Аудитория ${lesson.auditorium}`, lesson.building].filter(Boolean).join(' · ') || 'Аудитория не указана', 'muted'));
        if (lesson.auditorium) card.append(action('Как пройти', () => { navigate('navigation'); void openLesson(lesson); }, 'primary'));
      } else if (lesson.auditorium) {
        const room = action(`Ауд. ${lesson.auditorium}`, () => { navigate('navigation'); void openLesson(lesson); }, 'text-button my-day-room');
        room.setAttribute('aria-label', `Показать аудиторию ${lesson.auditorium} на карте`); card.append(room);
      } else card.append(el('p', 'Аудитория не указана', 'hint'));
      if (ended) { card.classList.add('is-ended'); card.querySelector('.my-day-time').append(el('span', 'Прошла', 'my-day-past')); }
      root.append(card);
    }
    root.append(action('Открыть расписание', () => navigate('schedule', date), 'text-button'));
  }
  async function load() {
    const ticket = ++revision; pending = true; if (!data) render();
    const date = today();
    try { const result = await request(`/api/app/schedule?${new URLSearchParams({ group, date, mode: 'day' })}`); if (ticket === revision) data = result; }
    catch { if (ticket === revision) data = { error: 'Не удалось загрузить расписание. Попробуй ещё раз.' }; }
    finally { if (ticket === revision) { pending = false; loadedDate = date; loadedAt = Date.now(); render(); } }
  }
  function refresh() {
    if (document.hidden || root.closest('[data-page]').hidden) return;
    if (group && !pending && (loadedDate !== today() || Date.now() - loadedAt > 60000)) void load();
    else if (!pending) render();
  }
  render();
  setInterval(refresh, 30000);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('unibot:route', refresh);
  return { setGroup(value) { value = value || ''; if (value === group) return; group = value; root.closest('[data-page]').classList.toggle('has-group', !!group); revision++; pending = false; data = null; if (group) void load(); else render(); } };
}
