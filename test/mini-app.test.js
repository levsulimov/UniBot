import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { createAppHandler, validateInitData, calculatorState } from '../src/mini-app.js';
import { Database } from '../src/database.js';
import { loadContent } from '../src/content.js';
import { loadConfig } from '../src/config.js';

const token = 'test-token-not-real';
function signed(id = '42', date = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ user: `{"id":${id},"first_name":"Test"}`, auth_date: String(date), query_id: 'test-query' });
  params.sort();
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', secret).update([...params].map(([k, v]) => `${k}=${v}`).join('\n')).digest('hex'));
  return params.toString();
}
const state = { scores: { 'Русский язык': 80, 'Математика': 75, 'Информатика': 90 },
  filters: { campus: 'moscow', form: 'full', funding: 'budget', sort: 'price' }, page: 0 };

test('MAX signature checks expiration, duplicate fields, tampering and exact int64 identity', () => {
  assert.equal(validateInitData(signed('9223372036854775801'), token), '9223372036854775801');
  for (const data of ['', signed() + '&hash=bad', signed() + '&query_id=duplicate', signed().replace('Test', 'Changed'),
    signed('42', 1), signed('42', Math.floor(Date.now() / 1000) + 3600), signed('-1')]) {
    assert.throws(() => validateInitData(data, token));
  }
  assert.throws(() => validateInitData(signed(), 'wrong-token'));
});

test('saved mini-app state accepts only valid subjects, integer scores and known filters', () => {
  assert.deepEqual(calculatorState(state), state);
  for (const value of [null, {}, { ...state, scores: { 'Русский язык': 80 } },
    { ...state, scores: { ...state.scores, 'Информатика': 101 } },
    { ...state, scores: { ...state.scores, 'Информатика': '90' } },
    { ...state, scores: { ...state.scores, 'Информатика': 90.5 } },
    { ...state, filters: { sort: 'unexpected' } }]) assert.throws(() => calculatorState(value));
});

test('mini-app serves only public assets and migrates saved scores only for authenticated users', async t => {
  const db = new Database(':memory:');
  db.saveCalculator('42', state, true);
  const server = http.createServer(createAppHandler({ content: loadContent(), db, token }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(`${base}/api/calculator/state`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  for (const path of ['/', '/app/', '/app/app.js', '/app/portal.js', '/app/router.js', '/app/portal.css', '/app/career.js', '/app/career-data.js', '/app/style.css', '/app/calculator.js', '/api/calculator/catalog', '/api/app/content']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(!(await response.text()).includes(token));
  }
  for (const path of ['/.env', '/src/config.js', '/data/unibot.sqlite', '/content/applicants/programs.json']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(base + '/health')).status, 503);
  assert.equal((await post({ action: 'load', userId: '42' })).status, 401);
  assert.equal((await post({ initData: signed(), action: 'save', state: {} })).status, 400);
  const loaded = await (await post({ initData: signed(), action: 'load' })).json();
  assert.deepEqual(loaded, { userId: '42', state });
  const other = await (await post({ initData: signed('43'), action: 'load', userId: '42' })).json();
  assert.equal(other.state, null);
  const changed = { ...state, scores: { ...state.scores, 'Русский язык': 95 } };
  assert.equal((await post({ initData: signed('43'), action: 'save', state: changed, userId: '42' })).status, 200);
  assert.equal(db.calculator('42').scores['Русский язык'], 80);
  assert.equal(db.calculator('43').scores['Русский язык'], 95);
  assert.equal(db.calculator('43').awaitingInput, false);
  assert.equal((await post({ initData: signed(), action: 'save', padding: 'a'.repeat(25000) })).status, 413);
});

test('mini-app launch configuration accepts a bot username rather than a website URL', () => {
  assert.equal(loadConfig({ MAX_BOT_TOKEN: token, MINI_APP_BOT_USERNAME: '@unibot_test' }).miniAppBotUsername, 'unibot_test');
  assert.throws(() => loadConfig({ MAX_BOT_TOKEN: token, MINI_APP_BOT_USERNAME: 'https://example.com/app/' }));
});

test('teacher contacts endpoint returns official directory data and rejects invalid names', async t => {
  const employeeDirectory = { lookup: async name => ({ name, email: 'mabramova@fa.ru', phone: '8 (499)503-4775',
    url: 'https://www.fa.ru/university/employee/abramova-marina-aleksandrovna' }) };
  const server = http.createServer(createAppHandler({ content: loadContent(), token, employeeDirectory }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const good = await fetch(`${base}/api/app/teacher?name=${encodeURIComponent('Абрамова М.А.')}`);
  assert.equal(good.status, 200);
  assert.equal((await good.json()).teacher.email, 'mabramova@fa.ru');
  assert.equal((await fetch(`${base}/api/app/teacher?name=${encodeURIComponent('https://evil.test/')}`)).status, 400);
});

test('portal profile requires signed identity, preserves scores and filters group events', async t => {
  const db = new Database(':memory:');
  db.updateUser('42', { study_group: 'A', role: 'freshman' });
  db.saveCalculator('42', state);
  const content = loadContent();
  content.freshmen.events.items = [
    { title: 'Public', text: 'public' }, { title: 'Group A', text: 'only A', groups: ['A'] },
    { title: 'Expired', text: 'old', endsAt: '2000-01-01' },
  ];
  const server = http.createServer(createAppHandler({ content, db, token }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(base + '/api/app/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ action: 'save', group: 'B', userId: '42' })).status, 401);
  const publicData = await (await fetch(base + '/api/app/content')).json();
  assert.deepEqual(publicData.events.items.map(i => i.title), ['Public']);
  const profile = await (await post({ action: 'load', initData: signed() })).json();
  assert.equal(profile.group, 'A');
  assert.deepEqual(profile.events.items.map(i => i.title), ['Public', 'Group A']);
  assert.equal((await post({ action: 'save', group: '\n', initData: signed() })).status, 400);
  await post({ action: 'save', group: ' B  25 ', initData: signed('43'), userId: '42' });
  assert.equal(db.user('43').study_group, 'B 25');
  assert.equal(db.user('42').study_group, 'A');
  assert.deepEqual(db.calculator('42').scores, state.scores);
});

test('portal schedule validates parameters, caches RUZ, serializes maps and recovers from outages', async t => {
  let calls = 0, failed = false;
  const schedule = { async load(group, date, finish) {
    calls++;
    if (failed) throw new Error('offline');
    if (group === 'missing') return { found: false, suggestions: ['ПИ25-2'] };
    return { found: true, group, lessons: [{ date: finish, beginLesson: '09:00', endLesson: '10:30', discipline: 'Математика', building: 'Москва, 4-й Вешняковский проезд, 4', auditorium: '101' }] };
  } };
  const server = http.createServer(createAppHandler({ content: loadContent(), schedule }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/app/schedule`;
  for (const query of ['?group=A&date=bad', '?group=&date=2026-09-22', '?group=A&mode=invalid']) assert.equal((await fetch(base + query)).status, 400);
  assert.equal(calls, 0);
  const url = base + '?group=A&date=2026-09-22&mode=map';
  const result = await (await fetch(url)).json();
  assert.equal(result.finish, '2026-10-05');
  assert.deepEqual(result.buildings[0].rooms, ['101']);
  assert.match(result.buildings[0].address, /4к3/);
  await fetch(url);
  assert.equal(calls, 1);
  const missing = await (await fetch(base + '?group=missing')).json();
  assert.deepEqual(missing.suggestions, ['ПИ25-2']);
  failed = true;
  assert.equal((await fetch(base + '?group=B')).status, 503);
  failed = false;
  assert.equal((await fetch(base + '?group=B')).status, 200);
});
