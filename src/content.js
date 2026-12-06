import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { SUBJECTS } from './admission-calculator.js';

const root = fileURLToPath(new URL('../content/', import.meta.url));
export function loadContent(directory = root) {
  const content = {};
  for (const category of ['applicants', 'freshmen']) {
    content[category] = {};
    for (const file of readdirSync(join(directory, category)).filter(name => name.endsWith('.json'))) {
      content[category][file.slice(0, -5)] = JSON.parse(readFileSync(join(directory, category, file), 'utf8'));
    }
  }
  return content;
}

export function sourceLine(source) {
  return `Источник: ${source.url}\nПериод: ${source.period || 'не указан источником'}; проверено: ${source.checkedAt}.`;
}

export function articleText(article, group, now = new Date()) {
  const blocks = [article.title];
  if (group) blocks.push(`Ваша группа: ${group}`);
  if (article.intro) blocks.push(article.intro);
  const items = article.items.filter(item =>
    (!item.endsAt || new Date(item.endsAt) >= now) &&
    (!item.groups?.length || item.groups.includes(group)));
  if (!items.length) blocks.push(article.emptyText || 'Проверенная информация пока не добавлена.');
  for (const item of items) {
    blocks.push(`${item.title}\n${item.text}${item.source ? `\n${sourceLine(item.source)}` : ''}`);
  }
  if (article.source) blocks.push(sourceLine(article.source));
  return blocks.join('\n\n');
}

export function validateContent(content) {
  const errors = [];
  function visit(value, path) {
    if (!value || typeof value !== 'object') return;
    if (value.url) {
      try {
        const url = new URL(value.url);
        if (url.protocol !== 'https:' || !(url.hostname === 'fa.ru' || url.hostname.endsWith('.fa.ru'))) errors.push(`${path}: unofficial source`);
      } catch { errors.push(`${path}: invalid URL`); }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value.checkedAt || '')) errors.push(`${path}: missing checkedAt`);
    }
    for (const [key, nested] of Object.entries(value)) visit(nested, `${path}.${key}`);
  }
  visit(content, 'content');
  const ids = new Set();
  for (const program of content.applicants.programs.items) {
    if (!/^[a-z0-9-]+$/.test(program.id) || ids.has(program.id)) errors.push('Invalid/duplicate program ID');
    ids.add(program.id);
    if (!program.source || !program.code || !program.name || !program.form || !program.campus) errors.push(`${program.id}: incomplete program`);
    for (const field of ['budgetPlaces', 'paidPlaces', 'catalogPrice']) {
      if (program[field] != null && (!Number.isInteger(program[field]) || program[field] < 0)) errors.push(`${program.id}: invalid ${field}`);
    }
  }
  for (const price of content.applicants.prices.items) {
    if (!ids.has(price.programId) || !/^\d{4}\/\d{4}$/.test(price.academicYear) ||
      !Number.isFinite(price.amount) || price.amount <= 0 || !price.source || !price.period) errors.push('Invalid price');
  }
  for (const score of content.applicants['passing-scores'].items) {
    if (!['minimum', 'passing', 'special-category'].includes(score.kind) || !score.year || !score.category || !score.source) errors.push('Invalid score');
  }
  const calculator = content.applicants.calculator;
  if (!calculator?.source || !calculator.examSource || !Array.isArray(calculator.items)) {
    errors.push('Missing calculator data or sources');
  } else {
    const minimums = calculator.minimums;
    if (!minimums?.academicYear || !minimums.source?.url || !Array.isArray(minimums.groups) ||
      ['moscowFull', 'moscowOther', 'branches'].some(scope => minimums.groups.filter(g => g.scope === scope).length !== 1) ||
      minimums.groups.some(g => !g.subjects || !Object.keys(g.subjects).length || Object.entries(g.subjects).some(([subject, values]) =>
        !SUBJECTS.includes(subject) || ['budget', 'paid'].some(f => !Number.isInteger(values?.[f]) || values[f] < 1 || values[f] > 100)))) {
      errors.push('Invalid calculator minimum scores');
    }
    const seen = new Set();
    for (const rule of calculator.items) {
      const program = content.applicants.programs.items.find(item => item.id === rule.programId);
      if (!program || seen.has(rule.programId) || rule.code !== program.code) errors.push('Invalid/duplicate calculator program');
      seen.add(rule.programId);
      if (rule.exams !== null && (!Array.isArray(rule.exams) || rule.exams.length !== 3 ||
        rule.exams.some(slot => !Array.isArray(slot) || !slot.length || new Set(slot).size !== slot.length ||
          slot.some(subject => !SUBJECTS.includes(subject))))) errors.push(`${rule.programId}: invalid exam combination`);
      const stats = rule.statistics;
      if (stats != null && (stats.kind !== 'average' || !Number.isInteger(stats.year) ||
        !Number.isFinite(stats.value) || stats.value < 0 || stats.value > 100)) errors.push(`${rule.programId}: invalid average score`);
    }
    if ([...ids].some(id => !seen.has(id))) errors.push('Missing calculator program rules');
  }
  if (errors.length) throw new Error(errors.join('\n'));
  return content;
}
