// Import a saved, complete set of official catalogue pages. No network requests.
// Usage: node scripts/import-programs.js <directory> <checkedAt>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const [directory, checkedAt] = process.argv.slice(2);
if (!directory || !/^\d{4}-\d{2}-\d{2}$/.test(checkedAt || '')) throw new Error('Specify page directory and verification date');
const clean = html => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/gu, ' ').trim();
const catalogPath = new URL('../content/applicants/programs.json', import.meta.url);
const old = JSON.parse(readFileSync(catalogPath, 'utf8'));
const normalize = text => text.toLocaleLowerCase('ru-RU').replace(/\s+/gu, ' ').trim();
const items = [];
for (let page = 1; ; page++) {
  if (page > 150) throw new Error('Catalogue pagination did not finish');
  const html = readFileSync(join(directory, page === 1 ? 'bachelor.html' : `bachelor-${page}.html`), 'utf8');
  const cards = html.split('<div class="education-card">').slice(1);
  if (!cards.length) throw new Error(`No cards on page ${page}`);
  for (const card of cards) {
    const field = label => clean(card.match(new RegExp(`ui-links__label">${label}</span>[\\s\\S]*?ui-links__link">([^<]*)`))?.[1] || '');
    const number = label => { const value = field(label); return /^\d+$/.test(value) ? Number(value) : null; };
    const tags = [...card.matchAll(/class="ui-tag">([^<]*)/g)].map(match => clean(match[1]));
    const direction = clean(card.match(/class="text-body-bold">([^<]*)/)?.[1] || '');
    const match = direction.match(/^(.*?)\s*\((\d{2}\.\d{2}\.\d{2})\)$/);
    const path = card.match(/education-card__link" href="([^"]+)"/)?.[1];
    const program = clean(card.match(/education-card__title">([\s\S]*?)<\/h4>/)?.[1] || '');
    const faculty = clean(card.match(/education-card__faculty">\s*<span[^>]*>([^<]*)/)?.[1] || '') || null;
    if (!match || !path || !program || tags.length < 2 || !field('Форма обучения')) throw new Error(`Incomplete card: ${path}`);
    const source = { url: path === '/' ? old.source.url : new URL(path, 'https://www.fa.ru').href, period: null, checkedAt };
    const previous = old.items.find(item => (path !== '/' && item.source.url === source.url) ||
      (normalize(item.program) === normalize(program) && item.campus === tags[1] && item.form === field('Форма обучения')));
    const price = field('Стоимость').replace(/\s|₽/gu, '');
    const identity = [path, match[2], program, tags[1], field('Форма обучения')].join('|');
    items.push({ id: previous?.id || `p-${createHash('sha256').update(identity).digest('hex').slice(0, 12)}`,
      code: match[2], name: match[1], program, shortName: match[1], level: tags[0], faculty,
      form: field('Форма обучения'), duration: previous?.duration || null, campus: tags[1],
      budgetPlaces: number('Бюджетных мест'), paidPlaces: number('Платных мест'),
      admissionYear: null, catalogPrice: /^\d+$/.test(price) ? Number(price) : null, source });
  }
  if (!html.includes('data-more=')) break;
}
if (new Set(items.map(item => item.id)).size !== items.length) {
  console.error(items.filter((item, index) => items.some((other, otherIndex) => otherIndex !== index && other.id === item.id)));
  throw new Error('Duplicate programs');
}
for (const previous of old.items) {
  if (!items.some(item => item.id === previous.id)) throw new Error(`Existing program was not matched: ${previous.id}`);
}
const result = { title: 'Направления',
  intro: 'Бакалавриат и специалитет: Москва и филиалы. Выберите направление, затем программу, место и форму обучения. Данные из официального каталога; год набора и учебный год цен в карточках каталога не указаны.',
  source: { ...old.source, checkedAt }, items };
writeFileSync(catalogPath, JSON.stringify(result, null, 2) + '\n');
console.log(`Imported ${items.length} programs, ${new Set(items.map(item => item.code)).size} directions`);
