import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';

export function eventKey(update) {
  if (update.update_type === 'message_created' && update.message?.body?.mid) return `message:${update.message.body.mid}`;
  if (update.update_type === 'message_callback' && update.callback?.callback_id) return `callback:${update.callback.callback_id}`;
  return createHash('sha256').update(JSON.stringify(update)).digest('hex');
}

export class Database {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS users (
        max_user_id TEXT PRIMARY KEY,
        role TEXT CHECK(role IS NULL OR role IN ('applicant','freshman')),
        study_group TEXT,
        state TEXT NOT NULL DEFAULT 'choose_role'
          CHECK(state IN ('choose_role','applicant_menu','waiting_for_group','freshman_menu','waiting_for_question')),
        last_bot_message_id TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS questions (
        id INTEGER PRIMARY KEY,
        max_user_id TEXT NOT NULL REFERENCES users(max_user_id),
        study_group TEXT,
        text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        event_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS admission_calculator (
        max_user_id TEXT PRIMARY KEY REFERENCES users(max_user_id),
        data TEXT NOT NULL,
        awaiting_input INTEGER NOT NULL DEFAULT 0 CHECK(awaiting_input IN (0,1))
      );
      CREATE TABLE IF NOT EXISTS inbox (
        id INTEGER PRIMARY KEY,
        event_key TEXT NOT NULL UNIQUE,
        payload TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      PRAGMA user_version = 1;
    `);
    if (!this.db.prepare('PRAGMA table_info(questions)').all().some(column => column.name === 'answer')) {
      this.db.exec('ALTER TABLE questions ADD COLUMN answer TEXT');
    }
  }
  user(id) {
    this.db.prepare('INSERT OR IGNORE INTO users(max_user_id) VALUES (?)').run(String(id));
    return this.db.prepare('SELECT * FROM users WHERE max_user_id = ?').get(String(id));
  }
  updateUser(id, patch) {
    const fields = ['role', 'study_group', 'state', 'last_bot_message_id'];
    const keys = Object.keys(patch);
    if (!keys.length || keys.some(key => !fields.includes(key))) throw new Error('Invalid user fields');
    this.user(id);
    this.db.prepare(`UPDATE users SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE max_user_id = ?`)
      .run(...keys.map(key => patch[key]), String(id));
    return this.user(id);
  }
  marker() { return this.db.prepare("SELECT value FROM metadata WHERE key = 'marker'").get()?.value; }
  calculator(id) {
    const row = this.db.prepare('SELECT * FROM admission_calculator WHERE max_user_id = ?').get(String(id));
    return row ? { ...JSON.parse(row.data), awaitingInput: Boolean(row.awaiting_input) } : null;
  }
  saveCalculator(id, data, awaitingInput = false) {
    this.user(id);
    const { awaitingInput: _ignored, ...stored } = data;
    this.db.prepare(`INSERT INTO admission_calculator VALUES (?, ?, ?)
      ON CONFLICT(max_user_id) DO UPDATE SET data=excluded.data, awaiting_input=excluded.awaiting_input`)
      .run(String(id), JSON.stringify(stored), Number(awaitingInput));
  }
  stopCalculatorInput(id) {
    this.db.prepare('UPDATE admission_calculator SET awaiting_input=0 WHERE max_user_id=?').run(String(id));
  }
  enqueueBatch(updates, marker) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insert = this.db.prepare('INSERT OR IGNORE INTO inbox(event_key, payload) VALUES (?, ?)');
      for (const update of updates) insert.run(eventKey(update), JSON.stringify(update));
      if (marker !== null && marker !== undefined) this.db.prepare("INSERT INTO metadata VALUES ('marker', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(marker));
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  pending() { return this.db.prepare("SELECT * FROM inbox WHERE status = 'pending' ORDER BY id LIMIT 100").all(); }
  complete(id) { this.db.prepare("UPDATE inbox SET status = 'done', payload = NULL WHERE id = ?").run(id); }
  fail(id) {
    this.db.prepare("UPDATE inbox SET attempts = attempts + 1, status = CASE WHEN attempts >= 4 THEN 'failed' ELSE 'pending' END WHERE id = ?").run(id);
  }
  prune() { this.db.exec("DELETE FROM inbox WHERE status = 'done' AND created_at < datetime('now', '-7 days')"); }
  saveQuestion(user, text, key) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT OR IGNORE INTO questions(max_user_id, study_group, text, event_key) VALUES (?, ?, ?, ?)')
        .run(user.max_user_id, user.role === 'freshman' ? user.study_group : null, text, key);
      this.updateUser(user.max_user_id, { state: 'waiting_for_question' });
      const question = this.db.prepare('SELECT id FROM questions WHERE event_key = ?').get(key);
      this.db.exec('COMMIT');
      return question.id;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  saveQuestionAnswer(id, text, status) {
    if (!['answered', 'unanswered'].includes(status) || typeof text !== 'string' || text.length > 3750) throw new Error('Invalid question answer');
    this.db.prepare('UPDATE questions SET answer = ?, status = ? WHERE id = ?').run(text, status, id);
  }
  questionByEvent(key) { return this.db.prepare('SELECT id, max_user_id, text, answer, status FROM questions WHERE event_key = ?').get(key); }
  close() { this.db.close(); }
}
