import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/database.js';
import { BotService } from '../src/bot-service.js';
import { loadContent, validateContent, articleText } from '../src/content.js';
import { processPending, runPolling } from '../src/polling.js';

let sequence = 0;
const userId = 447381606;
const message = (text, id = userId) => ({ update_type: 'message_created', message: {
  sender: { user_id: id }, recipient: { chat_type: 'dialog' }, body: { text, mid: `u${++sequence}` },
} });
const callback = (payload, mid, id = userId) => ({ update_type: 'message_callback', callback: {
  user: { user_id: id }, payload, callback_id: `c${++sequence}`,
}, message: { body: { mid }, recipient: { chat_type: 'dialog' } } });

function fixture(t, path = ':memory:') {
  const db = new Database(path);
  const sent = [], deleted = [], errors = [];
  const client = {
    async sendMessage(id, text, buttons) {
      assert.ok(text.length <= 4000, `MAX text limit exceeded: ${text.length}`);
      assert.ok(buttons.flat().every(button => button.type === 'link'
        ? button.url.startsWith('https://') : button.payload.length <= 128));
      const mid = `b${++sequence}`;
      sent.push({ id, text, buttons, mid });
      return { message: { body: { mid } } };
    },
    async deleteMessage(mid) { deleted.push(mid); },
    async answerCallback() {},
  };
  const content = validateContent(loadContent());
  const bot = new BotService(db, client, content, label => errors.push(label), {
    async load(group) { return { found: true, group, lessons: [] }; },
  });
  t.after(() => db.close());
  const click = payload => bot.handle(callback(payload, db.user(userId).last_bot_message_id));
  return { db, bot, client, content, sent, deleted, errors, click };
}


test('one menu opens without choosing a role or group for new and existing users', async t => {
  const f = fixture(t);
  f.bot.miniAppBotUsername = 'unibot_test';
  for (const state of ['choose_role', 'waiting_for_group', 'freshman_menu', 'applicant_menu']) {
    f.db.updateUser(userId, { state });
    await f.bot.handle(message('/start'));
    assert.deepEqual(f.sent.at(-1).buttons.flat().map(b => b.payload), ['m:contacts', 'm:faq', 'm:question']);
    assert.match(f.sent.at(-1).text, /https:\/\/max.ru\/unibot_test\?startapp/);
    assert.equal(f.db.user(userId).state, 'applicant_menu');
  }
});

test('saved group and calculator survive menu changes and database reopen', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'unibot-unified-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'db.sqlite');
  const db = new Database(path);
  db.updateUser(userId, { role: 'freshman', study_group: 'ПИ25-2', state: 'waiting_for_group' });
  const state = { scores: { 'Русский язык': 80, 'Математика': 75, 'Информатика': 90 } };
  db.saveCalculator(userId, state, true);
  const client = { async sendMessage() { return { message: { body: { mid: 'menu' } } }; }, async deleteMessage() {} };
  const bot = new BotService(db, client, loadContent());
  await bot.handle(message('/start'));
  db.close();
  const reopened = new Database(path);
  try {
    assert.equal(reopened.user(userId).study_group, 'ПИ25-2');
    assert.deepEqual(reopened.calculator(userId).scores, state.scores);
    assert.equal(reopened.calculator(userId).awaitingInput, false);
  } finally { reopened.close(); }
});

test('contacts and FAQ include materials for both audiences, with bounded pagination', async t => {
  const f = fixture(t);
  await f.bot.handle(message('/start'));
  for (const section of ['contacts', 'faq']) {
    let page = 0, text = '';
    do {
      await f.click('m:' + section + ':' + page);
      text += f.sent.at(-1).text;
      page++;
    } while (f.sent.at(-1).buttons.flat().some(b => b.payload === 'm:' + section + ':' + page));
    assert.match(text, /Поступление/);
    assert.match(text, /Учёба/);
    assert.match(text, /https:\/\/www.fa.ru/);
    if (section === 'contacts') assert.match(text, /2288@fa.ru/);
  }
});

test('old section and role buttons return the unified menu without erasing profile', async t => {
  const f = fixture(t);
  f.db.updateUser(userId, { role: 'freshman', study_group: 'ПИ25-2' });
  for (const payload of ['role:applicant', 'role:freshman', 'a:calculator', 'a:programs', 'f:scholarships', 'f:schedule', 'f:navigation']) {
    await f.click(payload);
    assert.equal(f.sent.at(-1).buttons.length, 3);
    assert.equal(f.db.user(userId).study_group, 'ПИ25-2');
  }
  await f.bot.handle(message('/group'));
  assert.match(f.sent.at(-1).text, /мини-приложения/);
  assert.equal(f.db.user(userId).state, 'applicant_menu');
});

test('question flow works without registration, rejects empty input, and cancels to main menu', async t => {
  const f = fixture(t);
  await f.click('m:question');
  assert.equal(f.db.user(userId).role, null);
  for (const input of ['', ' ', 'a'.repeat(3001), undefined]) {
    await f.bot.handle(message(input));
    assert.equal(f.db.user(userId).state, 'waiting_for_question');
    assert.equal(f.db.db.prepare('SELECT COUNT(*) AS n FROM questions').get().n, 0);
  }
  await f.bot.handle(message('Где получить справку?'));
  assert.match(f.sent.at(-1).text, /Студенческом офисе/);
  assert.match(f.sent.at(-1).text, /Источники:/);
  await f.bot.handle(message('Как войти в личный кабинет?'));
  assert.equal(f.db.db.prepare('SELECT COUNT(*) AS n FROM questions').get().n, 2);
  await f.bot.handle(message('/cancel'));
  assert.equal(f.sent.at(-1).buttons.length, 3);
});

test('questions and answers are saved once; delivery retry does not regenerate', async t => {
  const f = fixture(t);
  f.db.updateUser(userId, { role: 'freshman', study_group: 'ПИ25-2' });
  await f.click('f:question');
  let generated = 0;
  const answer = f.bot.answerer.answer.bind(f.bot.answerer);
  f.bot.answerer.answer = async (...args) => { generated++; return answer(...args); };
  const input = message('Где получить справку?');
  const send = f.client.sendMessage;
  f.client.sendMessage = async () => { throw new Error('network'); };
  await assert.rejects(f.bot.handle(input));
  f.client.sendMessage = send;
  await f.bot.handle(input);
  const rows = f.db.db.prepare('SELECT * FROM questions').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].study_group, 'ПИ25-2');
  assert.equal(rows[0].status, 'answered');
  assert.equal(generated, 1);
});

test('failed sends keep old message; delete and callback failures do not undo successful replacement', async t => {
  const f = fixture(t);
  await f.bot.handle(message('/start'));
  const previous = f.db.user(userId).last_bot_message_id, send = f.client.sendMessage;
  f.client.sendMessage = async () => { throw new Error('network'); };
  await assert.rejects(f.bot.handle(message('/menu')));
  assert.equal(f.db.user(userId).last_bot_message_id, previous);
  f.client.sendMessage = send;
  f.client.deleteMessage = async () => { throw new Error('network'); };
  f.client.answerCallback = async () => { throw new Error('network'); };
  await f.click('m:question');
  assert.equal(f.db.user(userId).state, 'waiting_for_question');
  assert.notEqual(f.db.user(userId).last_bot_message_id, previous);
  assert.equal(f.errors.length, 3);
});

test('stale buttons and group chat messages cannot mutate state; users stay isolated', async t => {
  const f = fixture(t);
  await f.bot.handle(message('/start'));
  const previous = f.db.user(userId).last_bot_message_id;
  await f.bot.handle(message('/menu'));
  await f.bot.handle(callback('m:question', previous));
  assert.equal(f.db.user(userId).state, 'applicant_menu');
  const groupMessage = message('Где справка?'); groupMessage.message.recipient.chat_type = 'chat';
  await f.bot.handle(groupMessage);
  await f.bot.handle(message('/start', '99'));
  await f.click('m:question');
  assert.equal(f.db.user('99').state, 'applicant_menu');
  assert.equal(f.db.user(userId).state, 'waiting_for_question');
});

test('persisted inbox deduplicates events and retries before moving on', async t => {
  const f = fixture(t);
  const input = message('/start');
  f.db.enqueueBatch([input, input], '9223372036854775800');
  assert.equal(f.db.pending().length, 1);
  assert.equal(f.db.marker(), '9223372036854775800');
  assert.equal(await processPending(f.db, { handle: async () => { throw new Error('transient'); } }, () => {}), false);
  assert.equal(f.db.pending()[0].attempts, 1);
  assert.equal(await processPending(f.db, f.bot), true);
  f.db.enqueueBatch([input], '9223372036854775801');
  assert.equal(f.db.pending().length, 0);
});

test('poison update is retained as failed after five attempts', async t => {
  const f = fixture(t);
  f.db.enqueueBatch([message('/start')], 42);
  for (let i = 0; i < 5; i++) await processPending(f.db, { handle: async () => { throw new Error(); } }, () => {});
  assert.equal(f.db.pending().length, 0);
  const row = f.db.db.prepare('SELECT * FROM inbox').get();
  assert.equal(row.status, 'failed');
  assert.ok(row.payload);
});

test('polling survives one network failure and respects abort', async t => {
  const f = fixture(t);
  const controller = new AbortController();
  let calls = 0;
  const health = {};
  await runPolling({ db: f.db, bot: f.bot, health, signal: controller.signal, logger: () => {},
    client: { async getUpdates() {
      calls++;
      if (calls === 1) throw new Error('network');
      controller.abort();
      return { updates: [], marker: 10 };
    } },
  });
  assert.equal(calls, 2);
  assert.equal(f.db.marker(), '10');
});

test('expired events are hidden', () => {
  const rendered = articleText({ title: 'Events', items: [
    { title: 'Past', text: 'old', endsAt: '2020-01-01' },
    { title: 'Future', text: 'new', endsAt: '2099-01-01' },
  ] }, 'ПИ25-2', new Date('2026-09-19'));
  assert.doesNotMatch(rendered, /Past/);
  assert.match(rendered, /Future/);
});

test('events for other groups are hidden with an explicit empty result', () => {
  const rendered = articleText({ title: 'Events', emptyText: 'Нет подходящих событий', items: [
    { title: 'Other group', text: 'private event', groups: ['Другая группа'] },
  ] }, 'ПИ25-2');
  assert.doesNotMatch(rendered, /private event/);
  assert.match(rendered, /Нет подходящих событий/);
});
