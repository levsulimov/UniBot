import { SUBJECTS, parseScores, calculatePrograms, defaultFilters, historicalScore } from './calculator.js';
import { reveal, skeleton } from './motion.js';

const $ = id => document.getElementById(id);
const fields = new Map();
let catalog, scores = null, filters = { ...defaultFilters }, results = [], visible = 8;
let initData = '', saving = false, pending = null, revision = 0;
const storageKey = 'unibot-calculator-guest-v1';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function link(text, url) {
  const node = element('a', text);
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') return element('span', text);
  node.href = parsed.href;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  node.addEventListener('click', event => {
    if (initData && window.WebApp?.openLink) {
      event.preventDefault();
      window.WebApp.openLink(parsed.href);
    }
  });
  return node;
}
async function request(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(path, { signal: controller.signal,
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос.');
    return data;
  } finally { clearTimeout(timer); }
}
function readScores() {
  const pairs = [];
  for (const [subject, input] of fields) {
    if (input.validity.badInput || (input.value !== '' && !/^\d{1,3}$/.test(input.value))) {
      input.focus();
      throw new Error('Баллы — целые числа от 0 до 100.');
    }
    if (input.value !== '') pairs.push(`${subject}: ${input.value}`);
  }
  return parseScores(pairs.join('; '));
}
function restore(state) {
  if (!state?.scores) return;
  try {
    const restored = parseScores(Object.entries(state.scores).map(([s, value]) => `${s}: ${value}`).join('; '));
    for (const [s, input] of fields) input.value = restored[s] ?? '';
    for (const key of Object.keys(defaultFilters)) {
      const select = $('filters').elements.namedItem(key);
      select.value = [...select.options].some(o => o.value === state.filters?.[key]) ? state.filters[key] : defaultFilters[key];
      filters[key] = select.value;
    }
    scores = restored;
    renderResults();
  } catch { /* Old or incomplete browser drafts must not break the calculator. */ }
}
function renderResults() {
  results = calculatePrograms(catalog.programs, catalog.calculator, catalog.prices, scores, filters);
  visible = 8;
  $('results-section').hidden = false;
  $('result-count').textContent = `Найдено программ: ${results.length}`;
  $('empty').hidden = results.length > 0;
  renderCards();
}
function metric(value, title) {
  const node = element('div', undefined, 'metric');
  node.append(element('strong', value), element('span', title));
  return node;
}
function card(row) {
  const p = row.program;
  const node = element('article', undefined, 'program');
  node.append(element('p', `${p.code} · ${p.name}`, 'code'), element('h3', p.program),
    element('p', `${p.campus} · ${p.form}`, 'location'));
  const metrics = element('div', undefined, 'metrics');
  metrics.append(metric(row.total, 'сумма ЕГЭ / 300'), metric(p.budgetPlaces ?? '—', 'бюджетных мест'), metric(p.paidPlaces ?? '—', 'платных мест'));
  node.append(metrics, element('p', row.price.label, 'price'));
  node.append(element('p', `Твои баллы соответствуют минимальным требованиям ${row.minimumYear}: ${row.eligible.map(f => f === 'budget' ? 'бюджет' : 'платное обучение').join(', ')}.`, 'statistics'));
  node.append(element('p', historicalScore(row.statistics), 'statistics'));
  const details = element('details');
  details.append(element('summary', 'Подробнее о программе'));
  const body = element('div', undefined, 'details-body');
  body.append(element('p', p.faculty || 'Факультет не указан'));
  if (p.duration) body.append(element('p', `Срок обучения: ${p.duration}`));
  body.append(element('p', 'Учтены твои результаты:'));
  const subjects = element('ul');
  row.subjects.forEach(s => subjects.append(element('li', `${s}: ${scores[s]}`)));
  body.append(subjects, element('p', `Допустимые предметы: ${row.exams.map(slot => slot.join(' / ')).join(' + ')}.`),
    element('p', 'Подтверждённого проходного балла для этой программы и категории конкурса нет. Средний балл не пересчитывается в проходной.'));
  const links = element('div', undefined, 'source-links');
  links.append(link('Карточка программы ↗', p.source.url), link('Источник стоимости ↗', row.price.source.url));
  body.append(links);
  details.append(body);
  node.append(details);
  return node;
}
function renderCards() {
  $('results').replaceChildren(...results.slice(0, visible).map(card));
  reveal($('results').children);
  $('more').hidden = visible >= results.length;
  $('more').textContent = `Показать ещё (${Math.min(8, results.length - visible)})`;
}
async function save() {
  const state = { scores, filters: { ...filters } };
  if (!initData) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      $('save-status').textContent = 'Баллы и фильтры сохранены в этом браузере.';
    } catch { $('save-status').textContent = 'Сохранение в браузере недоступно. При закрытии баллы могут потеряться.'; }
    return;
  }
  pending = { state, revision: ++revision };
  if (saving) return;
  saving = true;
  $('save-retry').hidden = true;
  while (pending) {
    const current = pending;
    pending = null;
    $('save-status').textContent = 'Сохраняем баллы…';
    try {
      await request('/api/calculator/state', { initData, action: 'save', state: current.state });
      if (current.revision === revision) $('save-status').textContent = 'Баллы и фильтры сохранены в твоём профиле MAX.';
    } catch (error) {
      if (current.revision === revision) {
        $('save-status').textContent = `Результаты рассчитаны, но не сохранены. ${error.message}`;
        $('save-retry').hidden = false;
      }
    }
  }
  saving = false;
}

for (const subject of SUBJECTS) {
  const label = element('label', subject === 'Математика' ? 'Математика (профиль)' : subject);
  const input = element('input');
  input.type = 'number'; input.min = '0'; input.max = '100'; input.step = '1';
  input.inputMode = 'numeric'; input.placeholder = '0–100'; input.name = subject;
  if (subject === 'Русский язык') input.required = true;
  label.append(input);
  $('subjects').append(label);
  fields.set(subject, input);
}
$('scores-form').addEventListener('input', () => {
  revision++;
  $('input-error').hidden = true;
  $('results-section').hidden = true;
  $('save-retry').hidden = true;
  $('save-status').textContent = 'Баллы изменены. Нажми «Подобрать программы», чтобы пересчитать и сохранить.';
});
$('scores-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    scores = readScores();
    $('input-error').hidden = true;
    renderResults();
    void save();
    $('results-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    $('input-error').textContent = error.message;
    $('input-error').hidden = false;
  }
});
$('filters').addEventListener('submit', event => event.preventDefault());
$('filters').addEventListener('change', () => {
  filters = Object.fromEntries(new FormData($('filters')));
  renderResults();
  void save();
});
$('reset-filters').addEventListener('click', () => {
  $('filters').reset();
  filters = { ...defaultFilters };
  renderResults();
  void save();
});
$('more').addEventListener('click', () => { visible += 8; renderCards(); });
$('save-retry').addEventListener('click', () => { void save(); });
$('retry').addEventListener('click', () => { void start(); });

async function start() {
  $('loading').hidden = false;
  $('loading').replaceChildren(skeleton('Загружаем калькулятор…'));
  $('load-error').hidden = true;
  $('calculator').hidden = true;
  try {
    catalog = await request('/api/calculator/catalog');
    const campusSelect = $('filters').elements.namedItem('campus');
    while (campusSelect.options.length > 2) campusSelect.remove(2);
    for (const campus of [...new Set(catalog.programs.items.map(p => p.campus))].filter(c => c !== 'Москва').sort((a, b) => a.localeCompare(b, 'ru'))) {
      const option = element('option', campus);
      option.value = campus;
      campusSelect.append(option);
    }
    const fragment = new URLSearchParams(location.hash.slice(1));
    initData = window.WebApp?.initData || (fragment.getAll('WebAppData').length === 1 ? fragment.get('WebAppData') : '') || '';
    $('sources').replaceChildren(link('Статистика приёма ↗', catalog.calculator.source.url),
      link('Перечень ЕГЭ ↗', catalog.calculator.examSource.url),
      link(`Минимальные баллы ${catalog.calculator.minimums.academicYear} ↗`, catalog.calculator.minimums.source.url),
      element('span', `Проверено: ${catalog.calculator.source.checkedAt}`));
    if (initData) {
      try {
        const saved = await request('/api/calculator/state', { initData, action: 'load' });
        restore(saved.state);
        $('save-status').textContent = saved.state ? 'Загружены твои сохранённые баллы.' : 'Результаты сохранятся в твоём профиле MAX.';
      } catch (error) {
        $('save-status').textContent = `Не удалось загрузить сохранённые баллы. ${error.message} Можно выполнить новый расчёт.`;
      }
    } else {
      try { restore(JSON.parse(localStorage.getItem(storageKey))); } catch { /* Storage may be disabled. */ }
      $('save-status').textContent = 'В браузере баллы сохраняются на этом устройстве. В MAX — в твоём профиле.';
    }
    $('calculator').hidden = false;
  } catch { $('load-error').hidden = false; }
  finally { $('loading').hidden = true; }
}
void start();
