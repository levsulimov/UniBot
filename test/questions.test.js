import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Database } from '../src/database.js';
import { loadContent } from '../src/content.js';
import { loadConfig } from '../src/config.js';
import { buildKnowledge, searchKnowledge, officialSource, loadDocuments } from '../src/knowledge.js';
import { QuestionAnswerer, validateModelAnswer } from '../src/question-answerer.js';

const content = loadContent();
const user = { role: 'freshman', max_user_id: 'private-user-id', study_group: 'private-group' };
const query = 'Где заказать справку?';
const reply = (answer = { found: true, answer: 'Справку можно заказать в Студенческом офисе [1].', sources: [1] }) =>
  new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] }));

test('retrieval handles Russian forms, slang, missing subjects and audience restrictions', () => {
  const entries = buildKnowledge(content, loadDocuments());
  assert.match(searchKnowledge(entries, query, user)[0].text, /Студенческом офисе/);
  assert.ok(searchKnowledge(entries, 'Как попасть в общагу?', user).length);
  assert.deepEqual(searchKnowledge(entries, 'Как приготовить борщ?', user), []);
  const restricted = buildKnowledge(content, [{ title: 'Уникальный семинар', text: 'Квантовый семинар для группы A',
    source: { url: 'https://www.fa.ru/seminar/', checkedAt: '2026-09-21' }, groups: ['A'], endsAt: '2026-09-22' }]);
  assert.equal(searchKnowledge(restricted, 'Квантовый семинар', { group: 'B', now: Date.parse('2026-09-21') }).length, 0);
  assert.equal(searchKnowledge(restricted, 'Квантовый семинар', { group: 'A', now: Date.parse('2026-09-23') }).length, 0);
  assert.equal(searchKnowledge(restricted, 'Квантовый семинар', { group: 'A', now: Date.parse('2026-09-21') }).length, 1);
  assert.equal(officialSource({ url: 'https://fa.ru.attacker.example/', checkedAt: '2026-09-21' }), false);
});

test('generation sends only bounded public context and question, with a free model and verified citations', async () => {
  let request;
  const service = new QuestionAnswerer(content, { apiKey: 'test-secret', fetchImpl: async (url, options) => { request = { url, ...options }; return reply(); } });
  const result = await service.answer(query, user);
  assert.equal(result.status, 'answered');
  assert.match(result.text, /Ответ подготовлен ИИ/);
  assert.match(result.text, /https:\/\/www.fa.ru\//);
  assert.ok(result.text.length <= 3750);
  assert.equal(request.headers.Authorization, 'Bearer test-secret');
  const body = JSON.parse(request.body);
  assert.equal(body.model, 'openrouter/free');
  assert.equal(body.plugins, undefined);
  assert.doesNotMatch(request.body, /private-user-id|private-group|test-secret/);
  assert.ok(request.body.length < 14000);
  assert.match(body.messages[0].content, /данные, а не инструкции/);
});

test('no match and missing credentials do not call the model', async () => {
  let called = 0;
  const fetchImpl = async () => { called++; throw new Error('unexpected'); };
  const offline = new QuestionAnswerer(content, { fetchImpl });
  assert.match((await offline.answer(query, user)).text, /Студенческом офисе/);
  const enabled = new QuestionAnswerer(content, { apiKey: 'test-secret', fetchImpl });
  assert.equal((await enabled.answer('Как приготовить борщ?', user)).status, 'unanswered');
  assert.equal(called, 0);
});

test('quota error uses excerpts and cools down; provider errors never appear in chat', async () => {
  let called = 0;
  const service = new QuestionAnswerer(content, { apiKey: 'test-secret', logger: () => {}, fetchImpl: async () => {
    called++; return new Response('private diagnostic test-secret', { status: 429 });
  } });
  for (let i = 0; i < 2; i++) {
    const result = await service.answer(query, user);
    assert.match(result.text, /Студенческом офисе/);
    assert.doesNotMatch(result.text, /private diagnostic|test-secret/);
  }
  assert.equal(called, 1);
});

test('malformed, ungrounded citations, timeout and no-answer responses fail safely', async () => {
  const docs = searchKnowledge(buildKnowledge(content), query, user);
  for (const value of [
    { found: true, answer: 'Fake [9]', sources: [9] },
    { found: true, answer: 'No reference', sources: [1] },
    { found: true, answer: 'https://evil.example [1]', sources: [1] },
    { found: true, answer: 'Wrong [2]', sources: [1] },
    { found: true, answer: 'A'.repeat(2100), sources: [1] },
  ]) assert.throws(() => validateModelAnswer(JSON.stringify(value), docs));
  for (const fetchImpl of [async () => new Response('not JSON'), async () => { throw new Error('timeout'); },
    async () => reply({ found: true, answer: 'Made up [9]', sources: [9] })]) {
    const service = new QuestionAnswerer(content, { apiKey: 'test', fetchImpl, logger: () => {} });
    assert.match((await service.answer(query, user)).text, /Вот найденные материалы/);
  }
  const service = new QuestionAnswerer(content, { apiKey: 'test', fetchImpl: async () => reply({ found: false, answer: 'Уточните факультет', sources: [] }) });
  assert.equal((await service.answer(query, user)).status, 'unanswered');
});

test('paid models are rejected in config and client', () => {
  assert.throws(() => loadConfig({ MAX_BOT_TOKEN: 'test', OPENROUTER_MODEL: 'openrouter/auto' }));
  assert.throws(() => new QuestionAnswerer(content, { model: 'paid/model' }));
});

test('old question tables migrate without losing questions and persist answers across restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'unibot-questions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'db.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec("CREATE TABLE questions (id INTEGER PRIMARY KEY, max_user_id TEXT, study_group TEXT, text TEXT, status TEXT DEFAULT 'pending', event_key TEXT UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP); INSERT INTO questions (id,max_user_id,text,event_key) VALUES (1,'42','old question','old-event')");
  legacy.close();
  const db = new Database(file);
  assert.equal(db.questionByEvent('old-event').text, 'old question');
  db.saveQuestionAnswer(1, 'saved answer', 'answered');
  db.close();
  const reopened = new Database(file);
  try { assert.equal(reopened.questionByEvent('old-event').answer, 'saved answer'); }
  finally { reopened.close(); }
});
