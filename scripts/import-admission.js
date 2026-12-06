// Offline import of official HTML saved in .tools. Never infer a passing score from an average.
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(`.tools/admission-${name}.html`, root), 'utf8');
const clean = value => value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/[\p{Cf}]/gu, '').replace(/\s+/gu, ' ').trim();
const norm = value => clean(value).toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
function tableRows(html) {
  const rows = [];
  for (const [index, row] of [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].entries()) {
    rows[index] ||= [];
    let col = 0;
    for (const cell of row[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
      while (rows[index][col] !== undefined) col++;
      const height = Number(/rowspan="(\d+)"/.exec(cell[1])?.[1] || 1);
      const width = Number(/colspan="(\d+)"/.exec(cell[1])?.[1] || 1);
      for (let y = 0; y < height; y++) {
        rows[index + y] ||= [];
        for (let x = 0; x < width; x++) rows[index + y][col + x] = clean(cell[2]);
      }
      col += width;
    }
  }
  return rows;
}
const tables = [...read('exams').matchAll(/<table\b[\s\S]*?<\/table>/gi)];
const examTable = tables.find(table => clean(table[0]).startsWith('Код, наименование направления'));
if (!examTable) throw new Error('Missing official EGE table');
const rules = {};
for (const row of tableRows(examTable[0])) {
  const codes = row[0]?.match(/\d{2}\.\d{2}\.\d{2}/g);
  if (!codes || !/^[123]$/.test(row[1]) || row[2] === 'или') continue;
  const subject = row[2].replace(/\*/g, '').trim();
  if (!subject) continue;
  for (const code of codes) {
    rules[code] ||= [[], [], []];
    const options = rules[code][Number(row[1]) - 1];
    if (!options.includes(subject)) options.push(subject);
  }
}
const allowed = ['Математика', 'Русский язык', 'Информатика', 'Физика', 'Биология', 'Обществознание', 'История', 'Иностранный язык', 'Литература'];
for (const [code, slots] of Object.entries(rules)) {
  if (slots.some(slot => !slot.length || slot.some(s => !allowed.includes(s)))) throw new Error(`Invalid subjects for ${code}: ${JSON.stringify(slots)}`);
}
const statisticsHtml = read('statistics');
if (!/data-index="0"[^>]*><span[^>]*>Статистика приема за 2025 год/.test(statisticsHtml)) throw new Error('Statistics year changed');
const statsTable = [...statisticsHtml.matchAll(/<table\b[\s\S]*?<\/table>/gi)][0]?.[0];
const statsRows = tableRows(statsTable || '');
if (statsRows[0]?.[4] !== 'Средний балл' || statsRows[0]?.[5] !== 'Конкурс') throw new Error('Statistics columns changed');
const statistics = statsRows.slice(1).map(row => ({ form: row[1], department: row[2], program: row[3],
  average: Number(row[4]?.replace(',', '.')), competition: Number(row[5]?.replace(',', '.')) }));
if (statistics.some(row => !row.program || !Number.isFinite(row.average) || row.average < 0 || row.average > 100)) throw new Error('Invalid statistics');
const catalog = JSON.parse(readFileSync(new URL('content/applicants/programs.json', root), 'utf8'));
const programAliases = {
  'бизнес - аудит и право': 'бизнес-аудит и право',
  'внешняя торговля, таможенное и валютное регулирование': 'внешняя торговля, таможенное и валютное регулирование (с углубленным изучением иностранных языков)',
  'финансовая разведка, управление рисками и экономическая безопасность': 'финансовая разведка, управление рисками бизнеса',
};
const programKey = name => programAliases[norm(name)] || norm(name);
const items = catalog.items.map(program => {
  const matches = statistics.filter(row => norm(row.program) === norm(program.program) && norm(row.form) === norm(program.form) &&
    (program.campus === 'Москва' ? norm(row.department) === norm(program.faculty || '') : norm(row.department).includes(norm(program.campus))));
  let match = matches.length === 1 ? matches[0] : null;
  const borrowed = program.campus !== 'Москва';
  if (borrowed) {
    const candidates = statistics.filter(row => programKey(row.program) === programKey(program.program));
    // Prefer the same study form and a Moscow faculty over the Open Education Institute.
    candidates.sort((a, b) => {
      const rank = row => (norm(row.form) === norm(program.form) ? 0 : norm(row.form) === 'очная' ? 10 : 20)
        + (row.department === 'Институт открытого образования' ? 1 : 0);
      return rank(a) - rank(b);
    });
    match = candidates[0] || null;
  }
  return { programId: program.id, code: program.code, exams: rules[program.code] || null,
    statistics: match ? { year: 2025, kind: 'average', value: match.average,
      competition: match.competition,
      campus: 'Москва', borrowed, program: match.program, form: match.form, department: match.department } : null };
});
const source = (url, period) => ({ url, period, checkedAt: '2026-09-20' });
const minimumGroups = [];
const scoreHtml = read('score');
if (!scoreHtml.includes('2024/2025')) throw new Error('Minimum score year changed');
const minimumTable = [...scoreHtml.matchAll(/<table\b[\s\S]*?<\/table>/gi)][0]?.[0];
for (const row of tableRows(minimumTable || '')) {
  if (row[0]?.startsWith('При приеме')) {
    minimumGroups.push({ scope: row[0].includes('(для филиалов)') ? 'branches'
      : row[0].includes('очно-заочной') ? 'moscowOther' : 'moscowFull', subjects: {} });
  } else if (allowed.includes(row[0]) && minimumGroups.length) {
    const budget = Number(row[2]), paid = Number(row[3]);
    if (!(budget > 0 && budget <= 100 && paid > 0 && paid <= 100)) throw new Error('Invalid minimum');
    minimumGroups.at(-1).subjects[row[0]] = { budget, paid };
  }
}
if (minimumGroups.length !== 3) throw new Error('Missing minimum groups');
const data = { title: 'Калькулятор поступления', admissionYear: 2026,
  minimums: { academicYear: '2024/2025', source: source('https://www.fa.ru/for-applicants/bachelor/score/', '2024/2025'), groups: minimumGroups },
  source: source('https://www.fa.ru/for-applicants/priyemka/statistika-priema/', 'Статистика за 2025 год'),
  examSource: source('https://www.fa.ru/for-applicants/bachelor/ispitaniya/', 'Перечень на сайте на дату проверки; год в таблице не указан'),
  statisticsYear: 2025, statistics, rules, items };
writeFileSync(new URL('content/applicants/calculator.json', root), JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({ rules: Object.keys(rules).length, programs: items.length,
  withoutExams: items.filter(item => !item.exams).map(item => item.code), matchedStatistics: items.filter(item => item.statistics).length,
  subjects: [...new Set(Object.values(rules).flat(2))] }));
