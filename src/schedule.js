export const RUZ_URL = 'https://ruz.fa.ru/ruz/';
const normalize = value => value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru-RU');
export const todayMoscow = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
export function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function shiftDay(date, offset) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

export class ScheduleClient {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }
  async request(path, params) {
    const url = new URL(path, 'https://ruz.fa.ru/api/');
    url.search = new URLSearchParams(params).toString();
    const response = await this.fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`RUZ HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid RUZ response');
    return data;
  }
  async load(group, date, finish = date) {
    if (!validDate(date) || !validDate(finish) || finish < date ||
      Date.parse(finish) - Date.parse(date) > 31 * 86400000) throw new Error('Invalid schedule date');
    const results = await this.request('search', { term: group, type: 'group' });
    const groups = results.filter(item => item?.type === 'group' && typeof item.label === 'string' && /^\d+$/.test(item.id));
    const matches = groups.filter(item => normalize(item.label) === normalize(group));
    if (matches.length !== 1) return { found: false, ambiguous: matches.length > 1,
      suggestions: [...new Set(groups.map(item => item.label))].slice(0, 8) };
    const lessons = await this.request(`schedule/group/${matches[0].id}`, {
      start: date.replaceAll('-', '.'), finish: finish.replaceAll('-', '.'), lng: '1',
    });
    if (lessons.some(item => !item || !validDate(item.date) || typeof item.discipline !== 'string' ||
      !/^\d{2}:\d{2}$/.test(item.beginLesson) || !/^\d{2}:\d{2}$/.test(item.endLesson))) {
      throw new Error('Invalid RUZ lesson');
    }
    return { found: true, group: matches[0].label, lessons: lessons
      .filter(item => item.date >= date && item.date <= finish && !Number(item.deletion_mark))
      .sort((a, b) => a.date.localeCompare(b.date) || a.beginLesson.localeCompare(b.beginLesson)) };
  }
}

export function schedulePages(group, date, lessons) {
  const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow',
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`));
  const header = `📅 Расписание\nГруппа: ${group}\n${day}\nВремя московское`;
  const blocks = lessons.map(item => [
    `${item.beginLesson}–${item.endLesson} · ${item.discipline}`,
    item.kindOfWork, item.lecturer && `Преподаватель: ${item.lecturer}`,
    item.auditorium && `Аудитория: ${item.auditorium}`, item.building,
    item.subGroup && `Подгруппа: ${item.subGroup}`, item.note, item.note_description,
  ].filter(Boolean).join('\n'));
  if (!blocks.length) blocks.push('На этот день в РУЗ занятий нет.');
  const pages = [];
  let body = '';
  // Preserve all text, including unusually long lesson notes, within MAX limits.
  for (const block of blocks) {
    let rest = `${block}\n\n`;
    while (rest.length) {
      const size = Math.min(rest.length, 3300 - body.length);
      body += rest.slice(0, size);
      rest = rest.slice(size);
      if (body.length === 3300) { pages.push(body.trim()); body = ''; }
    }
  }
  if (body) pages.push(body.trim());
  return pages.map((page, index) => `${header}\n\n${page}\n\nИсточник: ${RUZ_URL}${pages.length > 1 ? `\nСтраница ${index + 1}/${pages.length}` : ''}`);
}
