import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScores, bestCombination, calculatePrograms, defaultFilters, SUBJECTS, programPrice } from '../src/admission-calculator.js';
import { loadContent, validateContent } from '../src/content.js';

test('scores accept aliases and separators and reject invalid or duplicate results', () => {
  assert.deepEqual(parseScores('РУС:80\nмат = 75, инф 90'), {
    'Русский язык': 80, 'Математика': 75, 'Информатика': 90,
  });
  for (const text of [undefined, '', 'Русский 80; мат 90', 'Русский 101; мат 80; инф 90',
    'Русский -1; мат 80; инф 90', 'Русский 80.5; мат 80; инф 90',
    'Русский 80; рус 90; мат 75; инф 90', 'Русский 80; базовая математика 5; инф 90',
    'Русский 80; constructor 90; инф 90', 'а'.repeat(1501)]) assert.throws(() => parseScores(text));
});

test('best combination maximizes score without counting a subject twice or using zero', () => {
  assert.deepEqual(bestCombination([['Математика', 'Информатика'], ['Информатика'], ['Русский язык']],
    { 'Математика': 75, 'Информатика': 90, 'Русский язык': 80 }),
  { subjects: ['Математика', 'Информатика', 'Русский язык'], total: 245 });
  assert.equal(bestCombination([['Русский язык']], { 'Русский язык': 0 }), null);
  assert.equal(bestCombination([['Информатика'], ['Информатика']], { 'Информатика': 90 }), null);
  assert.equal(bestCombination(null, {}), null);
});

test('catalog selection applies filters and sorts unknown prices last', () => {
  const { applicants: a } = validateContent(loadContent());
  const scores = Object.fromEntries(SUBJECTS.map((s, i) => [s, 70 + i]));
  const calculate = filters => calculatePrograms(a.programs, a.calculator, a.prices, scores, { ...defaultFilters, ...filters });
  assert.ok(calculate({}).length > 0);
  for (const [filters, predicate] of [
    [{ campus: 'moscow' }, p => p.campus === 'Москва'],
    [{ campus: 'branches' }, p => p.campus !== 'Москва'],
    [{ form: 'full', funding: 'budget' }, p => p.form === 'Очная' && p.budgetPlaces > 0],
    [{ form: 'mixed', funding: 'paid' }, p => p.form === 'Очно-заочная' && p.paidPlaces > 0],
    [{ form: 'remote' }, p => p.form === 'Заочная'],
  ]) assert.ok(calculate(filters).every(row => predicate(row.program)));
  for (const [sort, value] of [['score', row => -row.total], ['price', row => row.price.amount ?? Infinity],
    ['places', row => -(row.program.budgetPlaces ?? -1)]]) {
    const rows = calculate({ sort });
    assert.ok(rows.every((row, i) => !i || value(rows[i - 1]) <= value(row)));
  }
  assert.equal(calculatePrograms(a.programs, a.calculator, a.prices,
    parseScores('рус 0; мат 80; инф 90')).length, 0);
});

test('content validation rejects broken calculator links, exam rules and misleading statistics', () => {
  for (const corrupt of [
    a => { a.calculator.items[0].programId = 'missing'; },
    a => { a.calculator.items.push(a.calculator.items[0]); },
    a => { a.calculator.items.pop(); },
    a => { a.calculator.items[0].exams = [['Unknown']]; },
    a => { a.calculator.items[0].statistics = { year: 2025, kind: 'passing', value: 90, category: 'test' }; },
  ]) {
    const content = loadContent();
    corrupt(content.applicants);
    assert.throws(() => validateContent(content));
  }
});

test('minimum scores distinguish campus and funding and reject below-threshold subjects', () => {
  const { applicants: a } = validateContent(loadContent());
  const select = (text, filters = {}) => calculatePrograms(a.programs, a.calculator, a.prices,
    parseScores(text), { ...defaultFilters, ...filters });
  assert.equal(select('рус 39; мат 100; инф 100').length, 0);
  const paid = select('рус 40; мат 40; инф 44');
  assert.ok(paid.length > 0);
  assert.ok(paid.every(row => row.eligible.join() === 'paid'));
  assert.equal(select('рус 50; мат 50; инф 50', { campus: 'moscow', form: 'full', funding: 'budget' }).length, 0);
  const branches = select('рус 50; мат 50; инф 50', { campus: 'branches', funding: 'budget' });
  assert.ok(branches.length > 0);
  const campus = branches[0].program.campus;
  const single = select('рус 50; мат 50; инф 50', { campus, funding: 'budget' });
  assert.ok(single.length > 0);
  assert.ok(single.every(row => row.program.campus === campus));
  assert.ok(select('рус 100; мат 100; инф 100', { campus: 'moscow' }).some(row => row.statistics?.value));
  assert.doesNotMatch(programPrice(a.programs.items[0], a.prices).label, /учебный год не указан/i);
});

test('branches borrow paired Moscow statistics for the corresponding program', () => {
  const { applicants: a } = validateContent(loadContent());
  const branches = a.programs.items.filter(p => p.campus !== 'Москва');
  let borrowed = 0;
  for (const program of branches) {
    const stats = a.calculator.items.find(r => r.programId === program.id).statistics;
    if (!stats) continue;
    borrowed++;
    assert.equal(stats.borrowed, true);
    assert.equal(stats.campus, 'Москва');
    assert.ok(a.calculator.statistics.some(row => row.program === stats.program && row.form === stats.form &&
      row.department === stats.department && row.average === stats.value && row.competition === stats.competition));
  }
  assert.ok(borrowed > 80);
  const digital = branches.find(p => p.program === 'Цифровая трансформация управления бизнесом');
  const stats = a.calculator.items.find(r => r.programId === digital.id).statistics;
  assert.equal(stats.value, 98.65);
  assert.equal(stats.competition, 34.75);
});
