const clean = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
// Correct the incomplete RUZ address using the building confirmed by the user.
const isVeshnyakovskyComplex = address => /^(?:г\.?\s*)?(?:Москва,?\s*)?4(?:-?й)?\s+Вешняковский\s+(?:проезд|пр[.-]?д|пр\.),?\s*(?:д(?:ом)?\.?\s*)?4\.?$/iu.test(clean(address));
const complexAddress = 'Москва, 4-й Вешняковский проезд, 4к3';

export function lessonBuildings(lessons) {
  const buildings = new Map();
  let missing = 0;
  for (const lesson of lessons) {
    const rawAddress = clean(lesson.building);
    const address = isVeshnyakovskyComplex(rawAddress) ? complexAddress : rawAddress;
    // A room label or online lesson is not a street address.
    if (!address || !/\d/u.test(address) || /онлайн|дистанц|online|zoom|teams|https?:|не указан/iu.test(address)) {
      missing++;
      continue;
    }
    const key = address.toLocaleLowerCase('ru-RU');
    if (!buildings.has(key)) buildings.set(key, { address, rooms: new Set(), next: lesson });
    const entry = buildings.get(key);
    const room = clean(lesson.auditorium);
    if (room) entry.rooms.add(room);
    if (`${lesson.date} ${lesson.beginLesson}` < `${entry.next.date} ${entry.next.beginLesson}`) entry.next = lesson;
  }
  return { buildings: [...buildings.values()].sort((a, b) =>
    `${a.next.date} ${a.next.beginLesson}`.localeCompare(`${b.next.date} ${b.next.beginLesson}`)), missing };
}

export function buildingMapLinks(address) {
  const destination = isVeshnyakovskyComplex(address) ? complexAddress : address;
  const search = new URL('https://yandex.ru/maps/');
  search.searchParams.set('text', destination);
  const links = [{ type: 'link', text: '📍 Найти на карте', url: search.href }];
  // RUZ sometimes lists multiple addresses in a single building field.
  if (!destination.includes(';')) {
    const route = new URL('https://yandex.ru/maps/');
    route.searchParams.set('rtext', `~${destination}`);
    route.searchParams.set('rtt', 'mt');
    links.push({ type: 'link', text: '🚇 Построить маршрут', url: route.href });
  }
  return links;
}
