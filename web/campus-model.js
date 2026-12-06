// Stable room keys and floor-local navigation coordinates are independent of SVG.
export function createCampusModel(data) {
  if (data.schemaVersion !== 1) throw new Error('Unsupported campus data');
  const floors = new Map(data.floors.map(floor => [floor.id, floor]));
  const rooms = data.floors.flatMap(floor => floor.rooms.map(room => ({ ...room, floorId: floor.id, buildingId: floor.buildingId, floor: floor.number })));
  const normalize = text => String(text).toLowerCase().replace(/ё/g, 'е').trim();
  return { ...data, floors, rooms,
    floor: (building, number) => floors.get(`${building}:${number}`),
    search(query) {
      const value = normalize(query);
      if (!value) return [];
      return rooms.filter(room => normalize([room.label, room.name, room.purpose, room.aliases].filter(Boolean).join(' ')).includes(value))
        .sort((a, b) => Number(normalize(b.label) === value) - Number(normalize(a.label) === value)).slice(0, 20);
    },
  };
}

export function floorBounds(floor) {
  const points = [...(floor.outline || []), ...Object.values(floor.navigation.nodes), ...floor.rooms.flatMap(r => [[r.rect[0], r.rect[1]], [r.rect[0] + r.rect[2], r.rect[1] + r.rect[3]]])];
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs) - 45, y = Math.min(...ys) - 45;
  return { x, y, w: Math.max(...xs) - x + 45, h: Math.max(...ys) - y + 45 };
}

// RUZ's В4 prefix identifies the campus, not the corpus number.
export function lessonRoomMatch(model, lesson) {
  const raw = String(lesson.auditorium || '').trim();
  const address = String(lesson.building || '').trim();
  const roomLabel = /^(?:ауд(?:итория)?\.?\s*)?(?:№\s*)?/iu;
  const campusPrefix = /^[вb]\s*-?\s*4\s*\/\s*/iu;
  const withoutLabel = raw.replace(roomLabel, '').trim();
  const hasCampusPrefix = campusPrefix.test(withoutLabel);
  // RUZ can put the room label on either side of the campus prefix.
  const roomText = withoutLabel.replace(campusPrefix, '').replace(roomLabel, '').trim();
  const query = roomText.match(/(?:^|[^\d])(\d{4})(?!\d)/u)?.[1] || '';
  const campus = /Вешняковск(?:ий|ого)\s+(?:проезд|пр[.-]?д|пр\.)/iu.test(address);
  if ((address && !campus) || (!campus && !hasCampusPrefix)) {
    return { query, rooms: [], message: 'На карте пока доступен только кампус на 4-м Вешняковском проезде. Проверь адрес занятия.' };
  }
  const rooms = query ? model.rooms.filter(room => String(room.label).trim() === query) : [];
  return { query, rooms, message: rooms.length ? 'Выбери нужное помещение:' : `Аудитория «${raw}» пока не найдена на плане. Проверь номер в расписании.` };
}
