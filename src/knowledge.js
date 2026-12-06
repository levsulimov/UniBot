import { existsSync, readFileSync } from 'node:fs';

export function officialSource(source) {
  try {
    const url = new URL(source.url);
    return url.href.length <= 1024 && (!source.period || (typeof source.period === 'string' && source.period.length <= 100)) && url.protocol === 'https:' && !url.username && !url.password &&
      (url.hostname === 'fa.ru' || url.hostname.endsWith('.fa.ru')) &&
      /^\d{4}-\d{2}-\d{2}$/.test(source.checkedAt || '');
  } catch { return false; }
}

export function loadDocuments(path = new URL('../content/knowledge.json', import.meta.url)) {
  if (!existsSync(path)) return [];
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(data.documents) || data.documents.length > 500) throw new Error('Invalid knowledge documents');
  for (const doc of data.documents) {
    if (!officialSource(doc.source) || typeof doc.title !== 'string' || !doc.title.trim() || doc.title.length > 200 ||
      typeof doc.text !== 'string' || !doc.text.trim() || doc.text.length > 200000 ||
      (doc.role && !['applicant', 'freshman'].includes(doc.role))) throw new Error('Invalid knowledge document');
  }
  return data.documents;
}

const stop = new Set('как где когда куда какой какая какие сколько мне меня мой моя мои для это что чтобы или при про хочу можно нужно узнать получить есть будет надо ли на по об от до за из со во не и а в с у к о я вы мы он она они чем почему пожалуйста подскажите расскажи расскажите университета университет финансовый'.split(' '));
function stem(word) {
  return word.length > 4 ? word.replace(/(?:иями|ями|ами|ого|ему|ому|ение|ения|ать|ять|ить|ешь|ете|ов|ев|ей|ам|ям|ах|ях|ой|ый|ий|ая|яя|ое|ее|ые|ие|ия|ии|ом|ем|а|я|ы|и|у|ю|е|о)$/u, '') : word;
}
export function terms(text) {
  return [...new Set((text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z0-9]+/gu) || [])
    .filter(word => word.length > 1 && !stop.has(word)).map(stem))];
}
const aliases = [
  [/общаг|общежит/u, 'общежитие заселение проживание'],
  [/стипух|стипенд/u, 'стипендия'],
  [/справк/u, 'справки студенческий офис'],
  [/парол|логин|войти|вход|учетн|кабинет/u, 'личный кабинет учетная запись'],
  [/пересда|хвост|задолж/u, 'пересдача академическая задолженность'],
  [/цен|стоим|сколько стоит|платн/u, 'стоимость обучение'],
];

export function buildKnowledge(content, documents = []) {
  const entries = [];
  function add(doc) {
    if (!officialSource(doc.source) || !doc.text?.trim()) return;
    // Keep excerpts small enough to cite and send in a bounded model context.
    const chunks = doc.text.match(/[\s\S]{1,1400}(?:\s|$)/g) || [doc.text.slice(0, 1400)];
    chunks.forEach(text => entries.push({ ...doc, text: text.trim(), terms: terms(`${doc.title} ${text}`), titleTerms: terms(doc.title) }));
  }
  for (const [category, role] of [['applicants', 'applicant'], ['freshmen', 'freshman']]) {
    for (const [section, article] of Object.entries(content[category])) {
      if (['calculator', 'scores'].includes(section)) continue;
      for (const item of article.items || []) {
        let text = item.text;
        let title = `${article.title}: ${item.title || item.program || item.name || ''}`;
        if (section === 'prices') {
          const program = content.applicants.programs.items.find(p => p.id === item.programId);
          if (!program) continue;
          title = `Стоимость обучения: ${program.program}`;
          text = `${program.name}. ${program.program}: ${item.amount} ${item.currency}, ${item.period}. Учебный год: ${item.academicYear}. ${item.note || ''}`;
        }
        if (section === 'programs') text = `${item.name}. Программа: ${item.program}. ${item.campus}. Форма: ${item.form}. Код: ${item.code}. Бюджетных мест: ${item.budgetPlaces ?? 'не указано'}. Платных мест: ${item.paidPlaces ?? 'не указано'}. Стоимость в каталоге: ${item.catalogPrice ?? 'не указано'}. Год мест и стоимости в каталоге не указан. Совпадение предметов и число мест не гарантируют поступление.`;
        add({ title, text,
          source: item.source || article.source, role, groups: item.groups, endsAt: item.endsAt });
      }
    }
  }
  documents.forEach(add);
  return entries;
}

export function searchKnowledge(entries, question, { role, group, now = Date.now() } = {}) {
  const original = terms(question);
  if (!original.length) return [];
  const query = new Set(original);
  for (const [pattern, words] of aliases) if (pattern.test(question.toLowerCase().replace(/ё/g, 'е'))) terms(words).forEach(t => query.add(t));
  const ranked = entries.filter(doc => (!doc.groups?.length || doc.groups.includes(group)) &&
    (!doc.endsAt || new Date(doc.endsAt).getTime() >= now)).map(doc => {
    const overlap = [...query].filter(t => doc.terms.includes(t));
    const score = overlap.reduce((sum, term) => sum + (doc.titleTerms.includes(term) ? 3 : 1), 0) +
      (overlap.length && doc.role === role ? 0.5 : 0);
    return { ...doc, score, overlap: overlap.length };
  }).filter(doc => doc.overlap > 0).sort((a, b) => b.score - a.score);
  if (!ranked.length || ranked[0].score < 2) return [];
  const seen = new Set();
  return ranked.filter(doc => {
    if (doc.score < ranked[0].score * 0.45) return false;
    const key = `${doc.source.url}:${doc.text}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 4);
}
