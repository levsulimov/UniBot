import { readFileSync } from 'node:fs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { parseApiJson } from './max-client.js';
import { SUBJECTS, defaultFilters } from './admission-calculator.js';
import { publicArticles, createScheduleRoute, validGroup } from './app-portal.js';
import { EmployeeDirectory } from './employee-directory.js';
const campuses = JSON.parse(readFileSync(new URL('../content/applicants/programs.json', import.meta.url), 'utf8')).items.map(p => p.campus);

const filterValues = { campus: ['all', 'moscow', 'branches', ...new Set(campuses)], form: ['all', 'full', 'mixed', 'remote'],
  funding: ['all', 'budget', 'paid'], sort: ['score', 'price', 'places'] };

export function calculatorState(value) {
  if (!value || typeof value !== 'object' || !value.scores || Array.isArray(value.scores)) throw new Error('Invalid scores');
  const entries = Object.entries(value.scores);
  if (entries.length < 3 || !Object.hasOwn(value.scores, 'Русский язык') || entries.some(([subject, score]) =>
    !SUBJECTS.includes(subject) || !Number.isInteger(score) || score < 0 || score > 100)) throw new Error('Invalid scores');
  const filters = { ...defaultFilters };
  for (const [key, allowed] of Object.entries(filterValues)) {
    if (value.filters?.[key] !== undefined) {
      if (!allowed.includes(value.filters[key])) throw new Error('Invalid filters');
      filters[key] = key === 'campus' && value.filters[key] === 'all' ? defaultFilters.campus : value.filters[key];
    }
  }
  return { scores: Object.fromEntries(entries), filters, page: 0 };
}

// https://dev.max.ru/docs/webapps/validation. Only signed data selects a database user.
export function validateInitData(data, token, now = Date.now()) {
  if (!token || typeof data !== 'string' || data.length > 16000) throw new Error('Unauthorized');
  const params = new URLSearchParams(data);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) throw new Error('Unauthorized');
  const hash = params.get('hash');
  if (!/^[a-f0-9]{64}$/i.test(hash || '')) throw new Error('Unauthorized');
  params.delete('hash');
  params.sort();
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const signature = createHmac('sha256', secret).update([...params].map(([k, v]) => `${k}=${v}`).join('\n')).digest();
  if (!timingSafeEqual(signature, Buffer.from(hash, 'hex'))) throw new Error('Unauthorized');
  const date = Number(params.get('auth_date'));
  if (!Number.isInteger(date) || date > now / 1000 + 30 || now / 1000 - date > 3600) throw new Error('Unauthorized');
  const user = parseApiJson(params.get('user') || '{}');
  if (!/^[1-9]\d{0,19}$/.test(String(user.id))) throw new Error('Unauthorized');
  return String(user.id);
}

export function createAppHandler({ content, db, token, schedule, employeeDirectory = new EmployeeDirectory(), health = { lastPollAt: null }, reviewMode = false }) {
  const scheduleRoute = createScheduleRoute(schedule);
  const assets = new Map([
    ['/', ['../web/index.html', 'text/html']],
    ['/app', ['../web/index.html', 'text/html']],
    ['/app/', ['../web/index.html', 'text/html']],
    ['/app/app.js', ['../web/app.js', 'text/javascript']],
    ['/app/career.js', ['../web/career.js', 'text/javascript']],
    ['/app/career-data.js', ['../web/career-data.js', 'text/javascript']],
    ['/app/portal.js', ['../web/portal.js', 'text/javascript']],
    ['/app/campus-map.js', ['../web/campus-map.js', 'text/javascript']],
    ['/app/campus-model.js', ['../web/campus-model.js', 'text/javascript']],
    ['/app/campus-routing.js', ['../web/campus-routing.js', 'text/javascript']],
    ['/app/campus-navigator.js', ['../web/campus-navigator.js', 'text/javascript']],
    ['/app/campus-data.json', ['../web/campus-data.json', 'application/json']],
    ['/app/campus.css', ['../web/campus.css', 'text/css']],
    ['/app/academic.css', ['../web/academic.css', 'text/css']],
    ['/app/splash.css', ['../web/splash.css', 'text/css']],
    ['/app/university-logo.svg', ['../web/university-logo.svg', 'image/svg+xml']],
    ['/app/university-mark.svg', ['../web/university-mark.svg', 'image/svg+xml']],
    ['/app/icons.svg', ['../web/icons.svg', 'image/svg+xml']],
    ['/app/icons.js', ['../web/icons.js', 'text/javascript']],
    ['/app/motion.js', ['../web/motion.js', 'text/javascript']],
    ['/app/lesson-time.js', ['../web/lesson-time.js', 'text/javascript']],
    ['/app/my-day.js', ['../web/my-day.js', 'text/javascript']],
    ['/app/router.js', ['../web/router.js', 'text/javascript']],
    ['/app/portal.css', ['../web/portal.css', 'text/css']],
    ['/app/style.css', ['../web/style.css', 'text/css']],
    ['/app/calculator.js', ['./admission-calculator.js', 'text/javascript']],
  ].map(([path, [file, type]]) => [path, { body: readFileSync(new URL(file, import.meta.url)), type }]));
  const catalog = JSON.stringify({ programs: content.applicants.programs, calculator: content.applicants.calculator,
    prices: content.applicants.prices, passingScores: content.applicants['passing-scores'] });
  return async (request, response) => {
    const send = (status, body, type = 'application/json') => {
      response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' https://st.max.ru; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'" });
      response.end(body);
    };
    try {
      const url = new URL(request.url, 'http://localhost');
      const path = url.pathname;
      if (request.method === 'GET' && path === '/health') {
        const ready = health.lastPollAt !== null && Date.now() - health.lastPollAt < 120000;
        return send(ready ? 200 : 503, JSON.stringify({ status: ready ? 'ok' : 'waiting_for_max' }));
      }
      if (request.method === 'GET' && assets.has(path)) {
        const asset = assets.get(path);
        if (reviewMode && asset.type === 'text/html') {
          const html = asset.body.toString('utf8').replace('<body>', '<body><p class="review-notice" role="note">Тестовый режим · группа DEMO-1 · расписание синтетическое, MAX и РУЗ не подключены</p>')
            .replace('<script defer src="https://st.max.ru/js/max-web-app.js"></script>', '');
          return send(200, html, asset.type);
        }
        return send(200, asset.body, asset.type);
      }
      if (request.method === 'GET' && path === '/api/calculator/catalog') return send(200, catalog);
      if (request.method === 'GET' && path === '/api/app/content') return send(200, JSON.stringify(publicArticles(content)));
      if (request.method === 'GET' && path === '/api/app/schedule') return scheduleRoute(url, send);
      if (request.method === 'GET' && path === '/api/app/teacher') {
        const name = url.searchParams.get('name') || '';
        if (name.length > 100 || !/^[а-яёa-z\s.\-]{3,100}$/iu.test(name)) return send(400, '{"error":"Invalid teacher name"}');
        try { return send(200, JSON.stringify({ teacher: await employeeDirectory.lookup(name) })); }
        catch { return send(503, '{"error":"Контакты преподавателя временно недоступны."}'); }
      }
      if (!['/api/calculator/state', '/api/app/profile'].includes(path)) return send(404, '{"error":"Not found"}');
      if (request.method !== 'POST') return send(405, '{"error":"Method not allowed"}');
      if (!request.headers['content-type']?.startsWith('application/json')) return send(415, '{"error":"Expected JSON"}');
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 24000) return send(413, '{"error":"Request too large"}');
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, '{"error":"Invalid JSON"}'); }
      let id;
      try { id = validateInitData(input?.initData, token); }
      catch { return send(401, '{"error":"Откройте мини-приложение заново из MAX."}'); }
      if (!db) return send(503, '{"error":"Сохранение временно недоступно."}');
      if (path === '/api/app/profile') {
        if (!['load', 'save'].includes(input.action)) return send(400, '{"error":"Invalid action"}');
        if (input.action === 'save') {
          if (!validGroup(input.group)) return send(400, '{"error":"Название группы: от 1 до 64 символов."}');
          db.updateUser(id, { study_group: input.group.trim().replace(/\s+/g, ' '), role: 'freshman' });
        }
        const user = db.user(id);
        return send(200, JSON.stringify({ group: user.study_group || '', events: publicArticles(content, user.study_group).events }));
      }
      if (input.action === 'load') {
        const saved = db.calculator(id);
        let state = null;
        if (saved?.scores) { try { state = calculatorState(saved); } catch { /* Ignore obsolete state. */ } }
        return send(200, JSON.stringify({ userId: id, state }));
      }
      if (input.action !== 'save') return send(400, '{"error":"Invalid action"}');
      let state;
      try { state = calculatorState(input.state); } catch { return send(400, '{"error":"Проверьте предметы, баллы и фильтры."}'); }
      db.saveCalculator(id, state);
      return send(200, '{"saved":true}');
    } catch {
      if (!response.headersSent) send(500, '{"error":"Не удалось выполнить запрос. Попробуйте ещё раз."}');
      else response.end();
    }
  };
}
