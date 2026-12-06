export const SUBJECTS = ['Русский язык', 'Математика', 'Информатика', 'Физика', 'Обществознание', 'История', 'Иностранный язык', 'Биология', 'Литература', 'Химия', 'География'];
const aliases = {
  'русский': 'Русский язык', 'русский язык': 'Русский язык', 'рус': 'Русский язык',
  'математика': 'Математика', 'профильная математика': 'Математика', 'математика профиль': 'Математика', 'мат': 'Математика',
  'информатика': 'Информатика', 'информатика и икт': 'Информатика', 'инф': 'Информатика',
  'физика': 'Физика', 'физ': 'Физика', 'обществознание': 'Обществознание', 'общество': 'Обществознание',
  'история': 'История', 'ист': 'История', 'иностранный язык': 'Иностранный язык', 'иностранный': 'Иностранный язык',
  'английский': 'Иностранный язык', 'английский язык': 'Иностранный язык', 'немецкий': 'Иностранный язык',
  'французский': 'Иностранный язык', 'испанский': 'Иностранный язык', 'китайский': 'Иностранный язык',
  'биология': 'Биология', 'литература': 'Литература', 'химия': 'Химия', 'география': 'География',
};

export function parseScores(text) {
  if (typeof text !== 'string' || text.length > 1500) throw new Error('Введите предметы и баллы текстом, до 1500 символов.');
  const scores = {};
  for (const part of text.trim().split(/[;\n,]+/u)) {
    if (!part.trim()) continue;
    const match = /^\s*([а-яёa-z\s-]+?)\s*[:=]?\s+(\d{1,3})\s*$/iu.exec(part)
      || /^\s*([а-яёa-z\s-]+?)\s*[:=]\s*(\d{1,3})\s*$/iu.exec(part);
    if (!match) throw new Error('Формат: Русский 80; математика 75; информатика 90. Баллы — целые числа от 0 до 100.');
    const name = match[1].toLocaleLowerCase('ru-RU').trim().replace(/\s+/g, ' ');
    const subject = Object.hasOwn(aliases, name) ? aliases[name] : null;
    if (!subject) throw new Error(`Неизвестный предмет: ${match[1].trim()}. Укажите полное название; базовая математика не подходит.`);
    if (Object.hasOwn(scores, subject)) throw new Error(`Предмет «${subject}» указан повторно. Оставьте один результат.`);
    const score = Number(match[2]);
    if (score > 100) throw new Error('Баллы каждого ЕГЭ должны быть от 0 до 100.');
    scores[subject] = score;
  }
  if (!Object.hasOwn(scores, 'Русский язык') || Object.keys(scores).length < 3) throw new Error('Укажите русский язык и минимум ещё два предмета.');
  return scores;
}

export function bestCombination(slots, scores) {
  if (!slots?.length) return null;
  let best = null;
  function visit(index, chosen, total) {
    if (index === slots.length) {
      if (!best || total > best.total) best = { subjects: [...chosen], total };
      return;
    }
    for (const subject of slots[index]) {
      // 0 represents an absent/unsuccessful result; it must not create a matching combination.
      if (!(scores[subject] > 0) || chosen.includes(subject)) continue;
      visit(index + 1, [...chosen, subject], total + scores[subject]);
    }
  }
  visit(0, [], 0);
  return best;
}

export const defaultFilters = { campus: 'branches', form: 'all', funding: 'all', sort: 'score' };
export function programPrice(program, prices) {
  const confirmed = prices.items.find(item => item.programId === program.id && item.academicYear === '2026/2027');
  return confirmed ? { amount: confirmed.amount, label: `${confirmed.amount.toLocaleString('ru-RU')} ₽ · ${confirmed.academicYear}, ${confirmed.period}`, source: confirmed.source }
    : { amount: program.catalogPrice ?? null, label: program.catalogPrice == null ? 'не опубликована'
      : `${program.catalogPrice.toLocaleString('ru-RU')} ₽ за первый год`, source: program.source };
}
export function calculatePrograms(catalog, data, prices, scores, filters = defaultFilters) {
  const rules = new Map(data.items.map(item => [item.programId, item]));
  const forms = { full: 'Очная', mixed: 'Очно-заочная', remote: 'Заочная' };
  const results = [];
  for (const program of catalog.items) {
    if (filters.campus === 'moscow' && program.campus !== 'Москва') continue;
    if (filters.campus === 'branches' && program.campus === 'Москва') continue;
    if (filters.campus && !['all', 'moscow', 'branches'].includes(filters.campus) && program.campus !== filters.campus) continue;
    if (forms[filters.form] && program.form !== forms[filters.form]) continue;
    if (filters.funding === 'budget' && !(program.budgetPlaces > 0)) continue;
    if (filters.funding === 'paid' && !(program.paidPlaces > 0)) continue;
    const rule = rules.get(program.id);
    const scope = program.campus !== 'Москва' ? 'branches' : program.form === 'Очная' ? 'moscowFull' : 'moscowOther';
    const minimums = data.minimums?.groups.find(group => group.scope === scope)?.subjects;
    const eligible = ['budget', 'paid'].filter(funding => {
      if (filters.funding && filters.funding !== 'all' && filters.funding !== funding) return false;
      if (!(program[funding === 'budget' ? 'budgetPlaces' : 'paidPlaces'] > 0)) return false;
      return Boolean(bestCombination(rule?.exams, Object.fromEntries(Object.entries(scores).filter(([subject, score]) =>
        Number.isFinite(minimums?.[subject]?.[funding]) && score >= minimums[subject][funding]))));
    });
    if (!eligible.length) continue;
    const combinations = eligible.map(funding => bestCombination(rule?.exams,
      Object.fromEntries(Object.entries(scores).filter(([subject, score]) => score >= (minimums?.[subject]?.[funding] ?? Infinity)))));
    const combination = combinations.sort((a, b) => b.total - a.total)[0];
    if (!combination) continue;
    results.push({ program, ...combination, eligible, minimumYear: data.minimums.academicYear,
      statistics: rule.statistics, exams: rule.exams, price: programPrice(program, prices) });
  }
  return results.sort((a, b) => {
    const priceA = a.price.amount ?? Infinity, priceB = b.price.amount ?? Infinity;
    const primary = filters.sort === 'price' ? (priceA === priceB ? 0 : priceA - priceB)
      : filters.sort === 'places' ? (b.program.budgetPlaces ?? -1) - (a.program.budgetPlaces ?? -1) : b.total - a.total;
    return primary || a.program.name.localeCompare(b.program.name, 'ru') || a.program.campus.localeCompare(b.program.campus, 'ru') || a.program.id.localeCompare(b.program.id);
  });
}

export function historicalScore(statistics) {
  return statistics ? `Средний балл зачисленных (${statistics.year}): ${statistics.value.toLocaleString('ru-RU')}.` +
    (Number.isFinite(statistics.competition) ? ` Конкурс: ${statistics.competition.toLocaleString('ru-RU')}.` : '') +
    (statistics.borrowed ? ` Данные Москвы: ${statistics.program}, ${statistics.form}, ${statistics.department}.` : '')
    : 'Средний балл 2025: нет однозначно сопоставленных данных.';
}
