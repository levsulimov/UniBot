import { ScheduleClient, validDate, shiftDay, todayMoscow, RUZ_URL } from './schedule.js';
import { lessonBuildings, buildingMapLinks } from './navigation.js';

export function validGroup(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(value) && !value.trim().startsWith('/');
}
export function publicArticles(content, group, now = Date.now()) {
  const selected = { dates: content.applicants.dates, dormitories: content.applicants.dormitories,
    scholarships: content.freshmen.scholarships, study: content.freshmen['study-process'], events: content.freshmen.events };
  return Object.fromEntries(Object.entries(selected).map(([key, article]) => [key, { ...article,
    items: article.items.filter(item => (!item.groups?.length || (group && item.groups.includes(group))) &&
      (!item.endsAt || Date.parse(item.endsAt) >= now)).map(({ groups, ...item }) => item),
  }]));
}

export function createScheduleRoute(schedule = new ScheduleClient()) {
  const cache = new Map(), pending = new Map();
  return async (url, send) => {
    const rawGroup = url.searchParams.get('group');
    const date = url.searchParams.get('date') || todayMoscow();
    const mode = url.searchParams.get('mode') || 'day';
    if (!validGroup(rawGroup) || !validDate(date) || !['day', 'map'].includes(mode)) {
      return send(400, JSON.stringify({ error: 'Укажи название группы и корректную дату.' }));
    }
    const group = rawGroup.trim().replace(/\s+/g, ' ');
    const key = `${group.toLowerCase()}|${date}|${mode}`;
    if (cache.has(key) && cache.get(key).until > Date.now()) return send(200, cache.get(key).body);
    if (!pending.has(key) && pending.size >= 4) return send(503, JSON.stringify({ error: 'Расписание сейчас загружают несколько пользователей. Попробуй через минуту.' }));
    try {
      if (!pending.has(key)) {
        const operation = schedule.load(group, date, mode === 'map' ? shiftDay(date, 13) : date).then(result => {
          const { buildings, missing } = lessonBuildings(result.lessons || []);
          const body = JSON.stringify({ ...result, date, finish: mode === 'map' ? shiftDay(date, 13) : date,
            source: result.synthetic === true ? null : RUZ_URL, missing, buildings: buildings.map(b => ({ ...b, rooms: [...b.rooms], links: buildingMapLinks(b.address) })) });
          if (cache.size >= 128) cache.delete(cache.keys().next().value);
          cache.set(key, { body, until: Date.now() + 60000 });
          return body;
        }).finally(() => pending.delete(key));
        pending.set(key, operation);
      }
      return send(200, await pending.get(key));
    } catch { return send(503, JSON.stringify({ error: 'Не удалось загрузить данные РУЗ. Попробуй ещё раз или открой официальный сайт расписания.' })); }
  };
}
