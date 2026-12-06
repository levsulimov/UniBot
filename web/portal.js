import { navigate, currentRoute } from './router.js';
import { historicalScore } from './calculator.js';
import { createCampusMap } from './campus-map.js';
import { iconBadge, appendLabel } from './icons.js';
import { reveal, skeleton } from './motion.js';
import { updateCurrentLessons } from './lesson-time.js';
import { createMyDay } from './my-day.js';

const $ = id => document.getElementById(id);
const campusMap = createCampusMap();
const selectCampusPlace = campusMap.select;
const myDay = createMyDay({ root: $('my-day'), request, navigate: (route, date) => {
  if (route === 'schedule') dateField.value = date || today();
  navigate(route);
  if (route === 'schedule' && groupField.value) void loadSchedule();
}, openLesson: campusMap.openLesson, today: () => today() });
const sections = {
  programs: ['Каталог программ', 'Направления, кампусы, стоимость и условия', 'programs', 'admission'],
  calculator: ['Калькулятор ЕГЭ', 'Подбор по предметам и результатам', 'calculator', 'admission'],
  career: ['Профессия на пробу', 'Попробуй рабочие задачи и найди свой профиль', 'career', 'admission'],
  dates: ['Важные даты', 'Сроки приёма и этапы поступления', 'dates', 'admission'],
  dormitories: ['Общежития', 'Получение места, документы и проживание', 'dormitories', 'admission'],
  schedule: ['Расписание', 'Все пары твоей группы на выбранный день', 'schedule', 'study'],
  navigation: ['Корпуса и маршруты', 'Аудитории и адреса из расписания', 'navigation', 'study'],
  scholarships: ['Стипендии', 'Виды выплат, условия и оформление', 'scholarships', 'study'],
  process: ['Учебный процесс', 'Личный кабинет, справки и учебные планы', 'process', 'study'],
  events: ['События', 'Проверенные анонсы и официальные источники', 'events', 'study'],
};
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) appendLabel(node, text);
  if (className) node.className = className;
  return node;
}
function button(text, action, className = 'secondary') {
  const node = el('button', text, className); node.type = 'button'; node.addEventListener('click', action); return node;
}
function external(text, raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return el('span', text);
    const node = el('a', text); node.href = url.href; node.target = '_blank'; node.rel = 'noopener noreferrer'; return node;
  } catch { return el('span', text); }
}
function source(source) {
  const node = el('div', undefined, 'article-source');
  if (source) node.append(external('Официальный источник ↗', source.url), el('span', `Проверено: ${source.checkedAt}. Период: ${source.period || 'не указан'}.`));
  return node;
}
async function request(url, body) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Не удалось загрузить данные. Попробуй ещё раз.');
  return data;
}
function failure(container, error, retry) {
  container.replaceChildren(el('p', error.message || 'Не удалось загрузить данные.', 'error'), button('Попробовать ещё раз', retry));
}
for (const [route, [title, description, icon, parent]] of Object.entries(sections)) {
  const card = el('button', undefined, 'section-card'); card.type = 'button'; card.dataset.route = route;
  card.append(iconBadge(icon), el('strong', title), el('span', description), iconBadge('arrow-right', 'tile-arrow'));
  $(parent + '-grid').append(card);
}

let articlePromise, catalogPromise, personalizedEvents;
const getArticles = () => articlePromise ??= request('/api/app/content').catch(error => { articlePromise = undefined; throw error; });
const getCatalog = () => catalogPromise ??= request('/api/calculator/catalog').catch(error => { catalogPromise = undefined; throw error; });
let articleRevision = 0;
async function renderArticle(route) {
  const revision = ++articleRevision;
  $('article-title').textContent = sections[route][0]; $('article-intro').textContent = sections[route][1];
  $('article-back').dataset.route = sections[route][3];
  const root = $('article-body'); root.replaceChildren(skeleton('Загружаем материалы…'));
  try {
    const articles = await getArticles();
    if (revision !== articleRevision || currentRoute() !== route) return;
    const article = route === 'events' && personalizedEvents ? personalizedEvents : articles[route === 'process' ? 'study' : route];
    root.replaceChildren();
    if (article.intro) root.append(el('p', article.intro, 'article-copy'));
    if (!article.items.length) root.append(el('p', article.emptyText || 'Проверенные материалы пока не добавлены.', 'empty'));
    for (const item of article.items) {
      const details = el('details', undefined, 'article-item');
      details.append(el('summary', item.title), el('p', item.text, 'article-copy'), source(item.source || article.source));
      root.append(details);
    }
    root.append(source(article.source));
  } catch (error) { if (revision === articleRevision) failure(root, error, () => renderArticle(route)); }
}

let catalog, programVisible = 12;
function programCard(p) {
  const node = el('article', undefined, 'program');
  node.append(el('p', `${p.code} · ${p.name}`, 'code'), el('h3', p.program), el('p', `${p.campus} · ${p.form}`, 'location'));
  const metrics = el('div', undefined, 'program-chips');
  metrics.append(el('span', `Бюджет: ${p.budgetPlaces ?? 'нет данных'}`), el('span', `Платные: ${p.paidPlaces ?? 'нет данных'}`));
  node.append(metrics);
  const details = el('details'); details.append(el('summary', 'Стоимость и условия'));
  const body = el('div', undefined, 'details-body');
  body.append(el('p', `${p.level || 'Уровень не указан'}. Факультет: ${p.faculty || 'не указан'}. Срок: ${p.duration || 'не указан'}.`));
  const prices = catalog.prices.items.filter(row => row.programId === p.id);
  for (const price of prices) body.append(el('p', `${price.amount.toLocaleString('ru-RU')} ₽ · ${price.period} · ${price.academicYear}. ${price.note || ''}`), source(price.source));
  if (p.catalogPrice != null) body.append(el('p', `В каталоге: ${p.catalogPrice.toLocaleString('ru-RU')} ₽. Учебный год этой цены не указан — уточни перед заключением договора.`));
  else if (!prices.length) body.append(el('p', 'Подтверждённая стоимость пока не добавлена.'));
  const rule = catalog.calculator.items.find(row => row.programId === p.id);
  if (rule) {
    body.append(el('p', `Предметы ЕГЭ: ${rule.exams.map(slot => slot.join(' / ')).join(' + ')}.`));
    body.append(el('p', historicalScore(rule.statistics), 'hint'));
  }
  if (catalog.passingScores) {
    body.append(el('h4', 'Проходные и минимальные баллы'));
    const scores = catalog.passingScores.items.filter(row => row.programId === p.id);
    if (!scores.length) body.append(el('p', catalog.passingScores.missingText));
    for (const score of scores) body.append(el('p', `${score.kind === 'passing' ? 'Проходной' : score.kind === 'minimum' ? 'Минимальный' : 'Отдельная категория'} балл: ${score.value}. ${score.year} год, ${score.category}.`), source(score.source));
    body.append(el('p', catalog.passingScores.explanation, 'hint'), source(catalog.passingScores.source));
  }
  body.append(el('p', 'Количество мест — данные каталога, а не остаток свободных мест. Год набора уточняй в приёмной комиссии. Статистика не гарантирует поступление.', 'hint'), source(p.source),
    button('Подобрать по моим баллам', () => navigate('calculator')));
  details.append(body); node.append(details); return node;
}
function renderPrograms(reset = false) {
  if (!catalog) return;
  if (reset) programVisible = 12;
  const data = new FormData($('program-search'));
  const normalize = text => text.toLowerCase().replace(/ё/g, 'е');
  const query = normalize(String(data.get('query')).trim());
  const programs = catalog.programs.items.filter(p => (!data.get('campus') || data.get('campus') === p.campus) &&
    (!data.get('form') || data.get('form') === p.form) && normalize(`${p.name} ${p.program} ${p.code}`).includes(query));
  $('catalog-status').textContent = `Найдено: ${programs.length} · Показано: ${Math.min(programVisible, programs.length)}`;
  $('program-list').replaceChildren(...programs.slice(0, programVisible).map(programCard));
  reveal($('program-list').children);
  if (!programs.length) $('program-list').append(el('p', 'Программ не найдено. Измени запрос или фильтры.', 'empty'));
  $('catalog-more').hidden = programs.length <= programVisible;
}
async function loadPrograms() {
  if (catalog) return;
  $('catalog-status').textContent = 'Загружаем каталог…';
  $('program-list').replaceChildren(skeleton('Загружаем программы…'));
  try {
    catalog = await getCatalog();
    for (const name of ['campus', 'form']) {
      const select = $('program-search').elements.namedItem(name);
      [...new Set(catalog.programs.items.map(p => p[name]))].sort((a, b) => a.localeCompare(b, 'ru')).forEach(value => {
        const option = el('option', value); option.value = value; select.append(option);
      });
    }
    renderPrograms();
  } catch (error) { $('catalog-status').textContent = ''; failure($('program-list'), error, loadPrograms); }
}
$('program-search').addEventListener('submit', event => event.preventDefault());
$('program-search').addEventListener('input', () => renderPrograms(true));
$('catalog-more').addEventListener('click', () => { programVisible += 12; renderPrograms(); });

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dateField = $('schedule-form').elements.namedItem('date'); dateField.value = today();
const groupField = $('schedule-form').elements.namedItem('group'), mapGroup = $('map-form').elements.namedItem('group');
let dirtyGroup = false, initData = '', groupSaveRevision = 0;
let groupSaveQueue = Promise.resolve();
function groupStatus(text, saved = false) {
  for (const id of ['group-status', 'map-group-status']) {
    const node = $(id); node.textContent = text;
    node.classList.toggle('save-confirmation', saved);
    if (saved) reveal([node]);
  }
}
for (const field of [groupField, mapGroup]) field.addEventListener('input', () => { dirtyGroup = true; groupSaveRevision++; });
function setGroup(group) { groupField.value = group || ''; mapGroup.value = group || ''; $('home-group').textContent = group ? `Группа ${group} · посмотреть пары` : 'Сохрани группу и смотри пары'; myDay.setGroup(group); }
async function saveGroup(group) {
  setGroup(group);
  const revision = ++groupSaveRevision;
  groupSaveQueue = groupSaveQueue.then(async () => {
    if (revision !== groupSaveRevision) return;
    try {
    if (initData) {
      const profile = await request('/api/app/profile', { initData, action: 'save', group });
      if (revision !== groupSaveRevision) return;
      personalizedEvents = profile.events;
    } else localStorage.setItem('unibot-group-v1', group);
    groupStatus(initData ? 'Группа сохранена в профиле MAX.' : 'Группа сохранена в этом браузере.', true);
  } catch {
    if (revision === groupSaveRevision) groupStatus('Не удалось сохранить группу. Расписание можно просматривать; для повторного сохранения отправь форму ещё раз.');
  }
  });
  return groupSaveQueue;
}
let dayRevision = 0, mapRevision = 0;
const teacherRequests = new Map();
function teacherContact(name, revision) {
  const box = el('div', undefined, 'teacher-contact');
  box.append(el('span', 'Преподаватель', 'teacher-label'), el('strong', name, 'teacher-name'));
  const details = el('div', 'Ищем контакты в справочнике Финуниверситета…', 'teacher-contact-status');
  box.append(details);
  if (!/^[а-яёa-z\s.\-]{3,100}$/iu.test(name)) {
    details.replaceChildren(external('Найти в справочнике ↗', 'https://www.fa.ru/university/employee/'));
    return box;
  }
  if (!teacherRequests.has(name)) teacherRequests.set(name,
    request(`/api/app/teacher?${new URLSearchParams({ name })}`).catch(() => { teacherRequests.delete(name); return null; }));
  void teacherRequests.get(name).then(result => {
    if (revision !== dayRevision) return;
    details.replaceChildren();
    const teacher = result?.teacher;
    if (teacher?.email) {
      const link = el('a', `✉ ${teacher.email}`, 'contact-link');
      link.href = `mailto:${teacher.email}`; details.append(link);
    }
    if (teacher?.phone) {
      const link = el('a', `☎ ${teacher.phone}`, 'contact-link');
      link.href = `tel:${teacher.phone.replace(/[^\d+]/g, '')}`; details.append(link);
    }
    if (teacher?.url) details.append(external('Карточка преподавателя ↗', teacher.url));
    else details.append(external('Найти в справочнике ↗', 'https://www.fa.ru/university/employee/'));
    if (teacher && !teacher.email && !teacher.phone) details.prepend(el('span', 'Контакты не указаны на сайте.', 'teacher-missing'));
    if (!result) details.prepend(el('span', 'Контакты сейчас недоступны.', 'teacher-missing'));
  });
  return box;
}
async function loadSchedule(mode = 'day') {
  const map = mode === 'map', form = $(map ? 'map-form' : 'schedule-form');
  if (!form.reportValidity()) return;
  const field = form.elements.namedItem('group'), group = field.value.trim().replace(/\s+/g, ' ');
  if (!group || /[\p{Cc}\p{Cf}]/u.test(group) || group.startsWith('/')) { field.setCustomValidity('Укажи корректное название группы.'); field.reportValidity(); field.oninput = () => field.setCustomValidity(''); return; }
  const date = map ? today() : dateField.value;
  const revision = map ? ++mapRevision : ++dayRevision;
  const root = $(map ? 'map-results' : 'schedule-results');
  const submit = form.querySelector('[type=submit]'); submit.disabled = true;
  root.replaceChildren(skeleton('Загружаем данные РУЗ…'));
  try {
    const result = await request(`/api/app/schedule?${new URLSearchParams({ group, date, mode })}`);
    if (revision !== (map ? mapRevision : dayRevision)) return;
    if (field.value.trim().replace(/\s+/g, ' ') !== group) {
      root.replaceChildren(el('p', 'Группа изменена. Отправь форму, чтобы загрузить новые данные.', 'hint')); return;
    }
    root.replaceChildren();
    if (!result.found) {
      root.append(el('p', result.ambiguous ? 'Найдено несколько групп с таким названием. Уточни название в РУЗ.' : 'Группа не найдена. Проверь полное название.', 'empty'));
      for (const suggestion of result.suggestions || []) root.append(button(suggestion, () => { field.value = suggestion; void loadSchedule(mode); }, 'suggestion'));
      return;
    }
    void saveGroup(result.group);
    if (map) root.append(el('p', `${result.group} · ${date} — ${result.finish}`, 'schedule-caption'));
    else {
      const heading = el('div', undefined, 'schedule-day-heading');
      heading.append(el('div', `${new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`))}`, 'schedule-day-date'),
        el('div', `${result.group} · ${result.lessons.length} ${result.lessons.length === 1 ? 'занятие' : result.lessons.length >= 2 && result.lessons.length <= 4 ? 'занятия' : 'занятий'}`, 'schedule-day-meta'));
      root.append(heading);
    }
    if (map) {
      if (!result.buildings.length) root.append(el('p', 'На эти даты адресов корпусов в расписании нет. Уточни аудитории в РУЗ.', 'empty'));
      result.buildings.forEach(building => {
        const card = el('article', undefined, 'building-card');
        card.append(iconBadge('dormitories'), el('h3', building.address), el('p', `Аудитории: ${building.rooms.join(', ') || 'не указаны'}`),
          el('p', `Ближайшее занятие: ${building.next.date}, ${building.next.beginLesson} · ${building.next.discipline}`, 'hint'));
        const links = el('div', undefined, 'source-links'); building.links.forEach(link => links.append(external(link.text, link.url)));
        if (/Вешняковск/iu.test(building.address) && /4к3|4\s*корп(?:ус)?\s*3/iu.test(building.address)) {
          links.prepend(button('Показать корпус 3 на схеме ↑', () => { selectCampusPlace('c3'); $('campus-map').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 'text-button'));
        }
        card.append(links); root.append(card);
      });
      if (result.missing) root.append(el('p', `Занятий без адреса для маршрута: ${result.missing}.`, 'hint'));
    } else {
      if (!result.lessons.length) root.append(el('p', 'На этот день занятий в РУЗ нет. Можно выбрать другую дату.', 'empty'));
      result.lessons.forEach(lesson => {
        const card = el('article', undefined, 'lesson');
        card.dataset.date = lesson.date || date;
        card.dataset.begin = lesson.beginLesson || '';
        card.dataset.end = lesson.endLesson || '';
        const time = el('div', undefined, 'lesson-time'); time.append(el('strong', lesson.beginLesson), el('span', lesson.endLesson));
        const body = el('div', undefined, 'lesson-body'); body.append(el('p', lesson.kindOfWork || 'Занятие', 'eyebrow'), el('h3', lesson.discipline));
        const live = el('span', 'Сейчас идёт', 'lesson-live'); live.hidden = true; body.prepend(live);
        const places = el('div', undefined, 'lesson-places');
        for (const value of [lesson.auditorium && `Аудитория ${lesson.auditorium}`, lesson.building,
          lesson.subGroup && `Подгруппа ${lesson.subGroup}`]) if (value) places.append(el('span', String(value)));
        if (places.childElementCount) body.append(places);
        if (lesson.auditorium) body.append(button('Аудитория на карте ↗', () => {
          navigate('navigation');void campusMap.openLesson(lesson);
        }, 'lesson-map-button'));
        if (lesson.lecturer) body.append(teacherContact(String(lesson.lecturer), revision));
        for (const value of [lesson.note, lesson.note_description]) if (value) body.append(el('p', String(value), 'lesson-detail'));
        card.append(time, body); root.append(card);
      });
      root.append(button('Посмотреть корпуса и маршруты ↗', () => { navigate('navigation'); void loadSchedule('map'); }, 'text-button'));
      updateCurrentLessons(root);
    }
  } catch (error) { if (revision === (map ? mapRevision : dayRevision)) failure(root, error, () => loadSchedule(mode)); }
  finally { if (revision === (map ? mapRevision : dayRevision)) { submit.disabled = false; reveal(root.children); } }
}
$('schedule-form').addEventListener('submit', event => { event.preventDefault(); void loadSchedule(); });
function refreshCurrentLessons() {
  if (!document.hidden && currentRoute() === 'schedule') updateCurrentLessons($('schedule-results'));
}
setInterval(refreshCurrentLessons, 1000);
document.addEventListener('visibilitychange', refreshCurrentLessons);
window.addEventListener('focus', refreshCurrentLessons);
window.addEventListener('unibot:route', refreshCurrentLessons);
$('map-form').addEventListener('submit', event => { event.preventDefault(); void loadSchedule('map'); });
for (const [id, offset] of [['previous-day', -1], ['next-day', 1], ['today', 0]]) $(id).addEventListener('click', () => {
  const date = new Date(`${dateField.value || today()}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return;
  date.setUTCDate(date.getUTCDate() + offset); dateField.value = offset ? date.toISOString().slice(0, 10) : today();
  void loadSchedule();
});
window.addEventListener('unibot:route', event => {
  const route = event.detail;
  if (route === 'programs') void loadPrograms();
  if (['dates', 'dormitories', 'scholarships', 'process', 'events'].includes(route)) void renderArticle(route);
});
async function profile() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  initData = window.WebApp?.initData || (fragment.getAll('WebAppData').length === 1 ? fragment.get('WebAppData') : '') || '';
  try {
    if (initData) {
      const data = await request('/api/app/profile', { initData, action: 'load' });
      personalizedEvents = data.events;
      if (!dirtyGroup) setGroup(data.group);
      if (currentRoute() === 'events') void renderArticle('events');
    } else {
      const saved = localStorage.getItem('unibot-group-v1');
      if (!dirtyGroup && saved && saved.length <= 64) setGroup(saved);
    }
  } catch { groupStatus('Не удалось загрузить сохранённую группу. Введи её вручную.'); }
}
navigate(currentRoute(), false);
void profile();
