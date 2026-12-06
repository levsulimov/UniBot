import http from 'node:http';
import { loadConfig } from './config.js';
import { MaxClient } from './max-client.js';
import { Database } from './database.js';
import { BotService } from './bot-service.js';
import { loadContent, validateContent } from './content.js';
import { runPolling } from './polling.js';
import { logError } from './logger.js';
import { createAppHandler } from './mini-app.js';
import { QuestionAnswerer } from './question-answerer.js';
import { loadDocuments } from './knowledge.js';

let config;
try { config = loadConfig(); }
catch (error) { console.error(`[ERROR] ${error.message}`); process.exit(1); }

let db, client, server;
try {
  const content = validateContent(loadContent());
  db = new Database(config.databasePath);
  client = new MaxClient(config);
  const answerer = new QuestionAnswerer(content, { apiKey: config.openRouterApiKey, model: config.openRouterModel, documents: loadDocuments() });
  const bot = new BotService(db, client, content, logError, undefined, config.miniAppBotUsername, answerer);
  const controller = new AbortController();
  const health = { lastPollAt: null };
  server = http.createServer(createAppHandler({ content, db, token: config.token, health }));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(config.port, config.host, resolve); });
  console.info('[INFO] UniBot started; MAX Long Polling enabled');
  const shutdown = () => { controller.abort(); server.close(); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  await runPolling({ db, client, bot, signal: controller.signal, health });
} catch (error) {
  logError('Application startup or database error', error);
  process.exitCode = 1;
} finally {
  server?.close();
  client?.close();
  db?.close();
}
