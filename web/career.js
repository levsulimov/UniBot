import { roles, situations, validAnswers, finalists, suggestedPrograms } from './career-data.js';
import { navigate } from './router.js';
import { reveal, skeleton, tween } from './motion.js';

const $ = id => document.getElementById(id);
const root = $('career-content');
const storageKey = 'unibot-career-v2';
let answers = situations.map(() => null), step = 0, started = false, complete = false;
let selectedRole = null;
let catalogPromise;
let previousProgress = 0, cancelProgress;
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, action, className = 'secondary') {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ answers, step, started, complete, selectedRole }));
    $('career-storage').textContent = 'Ответы сохранены в этом браузере. На другом устройстве они не появятся.';
  } catch {
    $('career-storage').textContent = 'Сохранение недоступно. Тест работает, но после закрытия страницы ответы могут потеряться.';
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && validAnswers(saved.answers) && Number.isInteger(saved.step) && saved.step >= 0 && saved.step < situations.length) {
    answers = saved.answers; step = saved.step; started = saved.started === true;
    complete = saved.complete === true && validAnswers(answers, true);
    if (complete && finalists(answers).some(row => row.id === saved.selectedRole)) selectedRole = saved.selectedRole;
    $('career-storage').textContent = 'Загружены ответы, сохранённые в этом браузере.';
  }
} catch { /* An unavailable store or obsolete draft must not block the test. */ }

function showPage(career) {
  navigate(career ? 'career' : 'calculator');
}

function heading(text) {
  const node = el('h2', text);
  node.tabIndex = -1;
  root.append(node);
  return node;
}
function render(focus = false) {
  cancelProgress?.();
  root.replaceChildren();
  if (complete) renderResult();
  else if (started) renderQuestion();
  else {
    root.append(el('p', '6 кейсов · 12 решений · 10–15 минут', 'career-eyebrow'));
    heading('Какие задачи тебе ближе?');
    root.append(el('p', 'Спаси фестиваль от отмены, расследуй сбой сервиса и проведи команду через сложный запуск. В каждом кейсе — исходные данные, ограничения и неожиданный поворот после первого решения.', 'career-lead'),
      el('p', 'Изучи вводные, выбери подход и реши, что делать при изменении условий. Затем отметь интерес к работе над кейсом. В конце — один итоговый профиль с объяснением и направлениями обучения.', 'muted'),
      el('p', 'Здесь нет оценки знаний и единственного правильного ответа. Это учебная проба, а не психологическая диагностика.', 'hint'),
      button('Попробовать себя →', () => { started = true; persist(); render(true); }, 'primary'));
  }
  if (focus) { root.querySelector('h2')?.focus(); reveal(root.children); }
}

function radioGroup(legendText, name, options, selected) {
  const fieldset = el('fieldset', undefined, 'career-options');
  fieldset.append(el('legend', legendText));
  options.forEach((text, i) => {
    const label = el('label', undefined, 'career-option');
    const input = el('input');
    input.type = 'radio'; input.name = name; input.value = String(i); input.required = true;
    input.checked = selected === i;
    label.append(input, el('span', text));
    fieldset.append(label);
  });
  return fieldset;
}

function renderQuestion() {
  const situation = situations[step];
  root.append(el('p', `Ситуация ${step + 1} из ${situations.length}`, 'career-eyebrow'));
  const progress = el('progress');
  const completed = answers.filter(Boolean).length;
  progress.max = situations.length; progress.value = previousProgress;
  cancelProgress = tween(previousProgress, completed, value => { progress.value = value; });
  previousProgress = completed;
  progress.setAttribute('aria-label', 'Завершено ситуаций');
  progress.setAttribute('aria-valuenow', completed);
  root.append(progress);
  heading(situation.title);
  root.append(el('p', situation.context, 'career-lead'));
  const briefing = el('section', undefined, 'career-briefing');
  briefing.append(el('h3', 'Что известно'));
  const facts = el('ul');
  situation.facts.forEach(fact => facts.append(el('li', fact)));
  briefing.append(facts, el('p', situation.mission));
  root.append(briefing, el('p', 'Учебный кейс: все числа и события вымышлены.', 'hint'));
  const form = el('form');
  form.append(radioGroup('Решение 1. С какого подхода начнёшь?', 'choice', situation.options.map(o => o.text), answers[step]?.choice));
  const second = el('section', undefined, 'career-second');
  second.hidden = !answers[step];
  const consequence = el('p', answers[step] ? situation.options[answers[step].choice].feedback : '', 'muted');
  second.append(el('h3', 'Твой подход'), consequence, el('h3', 'Ситуация меняется'), el('p', situation.twist, 'career-lead'),
    radioGroup('Решение 2. Что предпримешь теперь?', 'decision', situation.decisions.map(o => o.text), answers[step]?.decision),
    radioGroup('Насколько тебе интересна работа над этим кейсом?', 'interest', ['Не моё', 'Нейтрально', 'Было бы интересно'], answers[step]?.interest));
  // Hidden required fields are disabled until the first decision is selected.
  second.querySelectorAll('input').forEach(input => { input.disabled = second.hidden; });
  form.append(second);
  form.querySelectorAll('input[name=choice]').forEach(input => input.addEventListener('change', () => {
    consequence.textContent = situation.options[Number(input.value)].feedback;
    second.hidden = false;
    second.querySelectorAll('input').forEach(field => { field.disabled = false; });
  }));
  const actions = el('div', undefined, 'career-actions');
  const capture = () => {
    const data = new FormData(form);
    if (!data.has('choice') || !data.has('decision') || !data.has('interest')) return false;
    answers[step] = { choice: Number(data.get('choice')), decision: Number(data.get('decision')), interest: Number(data.get('interest')) };
    selectedRole = null;
    return true;
  };
  // Save complete answers immediately, including edits before going back.
  form.addEventListener('change', () => { if (capture()) persist(); });
  if (step > 0) actions.append(button('← Назад', () => { capture(); step--; persist(); render(true); }));
  const next = el('button', step === situations.length - 1 ? 'Посмотреть итог →' : 'Дальше →', 'primary');
  next.type = 'submit';
  actions.append(next); form.append(actions);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!capture()) return;
    if (step < situations.length - 1) step++;
    else {
      const missing = answers.findIndex(a => !a);
      if (missing >= 0) step = missing;
      else complete = true;
    }
    persist(); render(true);
  });
  root.append(form);
}

async function loadPrograms(container, roleId) {
  container.replaceChildren(skeleton('Загружаем направления…', 2));
  try {
    catalogPromise ??= fetch('/api/calculator/catalog', { signal: AbortSignal.timeout(12000) })
      .then(response => { if (!response.ok) throw new Error('Catalog unavailable'); return response.json(); })
      .then(data => { if (!Array.isArray(data.programs?.items)) throw new Error('Invalid catalog'); return data.programs.items; })
      .catch(error => { catalogPromise = undefined; throw error; });
    const programs = suggestedPrograms(await catalogPromise, roleId);
    container.replaceChildren();
    if (!programs.length) container.append(el('p', 'В каталоге пока нет связанных направлений.', 'hint'));
    for (const program of programs) {
      const details = el('details');
      details.append(el('summary', `${program.code} · ${program.name}`));
      details.append(el('p', `Пример программы: ${program.program}. ${program.campus}, ${program.form}.`, 'hint'));
      const url = new URL(program.source.url);
      if (url.protocol === 'https:') {
        const link = el('a', 'Посмотреть программу на сайте вуза ↗');
        link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        details.append(link);
      }
      container.append(details);
    }
  } catch {
    container.replaceChildren(el('p', 'Не удалось загрузить направления. Твой итог готов и сохранён, если браузер разрешает сохранение.', 'hint'),
      button('Повторить загрузку', () => void loadPrograms(container, roleId), 'text-button'));
  }
}

function renderResult() {
  const candidates = finalists(answers);
  if (candidates.length > 1 && !candidates.some(row => row.id === selectedRole)) {
    root.append(el('p', 'Последний выбор', 'career-eyebrow'));
    heading('Какую работу ты хотел бы продолжить?');
    root.append(el('p', 'Несколько подходов получили одинаковый результат. Выбери задачу, которой ты охотнее посвятил бы ещё час: это поможет собрать один итоговый профиль.', 'career-lead'));
    const form = el('form');
    form.append(radioGroup('Выбери одну задачу', 'final-role', candidates.map(row => roles[row.id].next)));
    const submit = el('button', 'Получить мой итог →', 'primary'); submit.type = 'submit'; form.append(submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = new FormData(form).get('final-role');
      if (value === null) return;
      selectedRole = candidates[Number(value)].id; persist(); render(true);
    });
    root.append(form, button('Вернуться к кейсам', () => { complete = false; step = 0; persist(); render(true); }, 'text-button'));
    return;
  }
  const top = candidates.find(row => row.id === selectedRole) || candidates[0];
  root.append(el('p', 'Профессия на пробу · твой итог', 'career-eyebrow'));
  heading(`Твой профиль: ${roles[top.id].name}`);
  const noInterest = answers.every(a => a.interest === 0);
  root.append(el('p', noInterest
    ? 'Ни один кейс не вызвал интереса. Этот профиль описывает только выбранный способ работы, а не рекомендует профессию. Стоит попробовать задачи из других областей.'
    : `Тебе ближе подход «${roles[top.id].verb.toLowerCase()}». Он проявился в твоих решениях${candidates.length > 1 ? ' и был уточнён твоим финальным выбором' : ''}. Начни знакомство с профессиями с задач этого типа.`, 'career-lead'));
  const explanation = el('details');
  explanation.append(el('summary', 'Как получился итог'), el('p', 'В каждом кейсе учитываются два решения. У всех ролей по шесть возможностей быть выбранными. Сначала сравниваем число выборов, при равенстве — интерес к соответствующим кейсам. При полном равенстве итог уточняет твой выбор дополнительной задачи. Это авторская учебная механика, а не измерение способностей и не психологическая диагностика.', 'hint'));
  root.append(explanation);
    const role = roles[top.id];
    const article = el('article', undefined, 'career-role');
    article.append(el('h3', 'Почему такой итог'), el('p', `Этот подход ты выбрал в ${top.choices} из 12 решений.`),
      el('p', `Он проявился в кейсах: ${top.evidence.map(i => `«${situations[i].title}»`).join(', ')}.`));
    article.append(
      el('h4', 'Следующая проба'), el('p', role.next), el('h4', 'Какие направления изучить'));
    const programs = el('div'); article.append(programs); root.append(article);
    void loadPrograms(programs, top.id);
  root.append(el('p', 'Связь ролей с направлениями подобрана редакционно. Здесь не учитываются твои ЕГЭ и условия поступления — их можно отдельно проверить в калькуляторе.', 'hint'));
  const review = el('details', undefined, 'career-review');
  review.append(el('summary', 'Разбор моих решений'));
  answers.forEach((answer, i) => {
    const option = situations[i].options[answer.choice];
    const decision = situations[i].decisions[answer.decision];
    review.append(el('h3', situations[i].title), el('p', `Первый подход: ${option.text}`), el('p', option.feedback, 'muted'),
      el('p', `После изменения условий: ${decision.text}`), el('p', decision.feedback, 'muted'));
  });
  root.append(review, button('Проверить мои предметы и баллы →', () => {
    showPage(false); $('scores-title').scrollIntoView({ behavior: 'smooth' });
    document.querySelector('#subjects input')?.focus();
  }, 'primary'));
  root.append(button('Изменить ответы', () => { complete = false; selectedRole = null; step = 0; persist(); render(true); }, 'text-button'));
  const reset = el('details', undefined, 'career-reset');
  reset.append(el('summary', 'Пройти заново'), el('p', 'Текущие ответы и итог будут заменены новым прохождением.', 'hint'),
    button('Сбросить ответы и начать', () => { answers = situations.map(() => null); selectedRole = null; step = 0; complete = false; started = true; persist(); render(true); }));
  root.append(reset);
}
render();
