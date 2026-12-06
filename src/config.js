import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

export function loadConfig(env = process.env, cwd = process.cwd(), requireToken = true) {
  const file = resolve(cwd, '.env');
  const values = { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...env };
  if (values.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('Уберите NODE_TLS_REJECT_UNAUTHORIZED=0. Используйте MAX_CA_CERT_PATH для доверенного PEM-сертификата.');
  }
  const token = values.MAX_BOT_TOKEN?.trim();
  if (requireToken && (!token || token === 'replace-me')) {
    throw new Error('Укажите MAX_BOT_TOKEN в локальном .env (см. .env.example).');
  }
  const baseUrl = values.MAX_API_BASE_URL || 'https://platform-api2.max.ru';
  let url;
  try { url = new URL(baseUrl); } catch { throw new Error('Некорректный MAX_API_BASE_URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('MAX_API_BASE_URL должен быть HTTPS origin без пути и параметров.');
  }
  const port = Number(values.PORT || 3000);
  const openRouterApiKey = values.OPENROUTER_API_KEY?.trim() || '';
  const openRouterModel = values.OPENROUTER_MODEL?.trim() || 'openrouter/free';
  if (openRouterModel !== 'openrouter/free' && !/^[\w.-]+\/[\w.:-]+:free$/.test(openRouterModel)) {
    throw new Error('OPENROUTER_MODEL: разрешены только openrouter/free или модели с суффиксом :free.');
  }
  const miniAppBotUsername = values.MINI_APP_BOT_USERNAME?.trim().replace(/^@/, '') || '';
  if (miniAppBotUsername && !/^[a-zA-Z0-9_]{1,100}$/.test(miniAppBotUsername)) throw new Error('MINI_APP_BOT_USERNAME должен содержать имя бота MAX, без URL.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT должен быть от 1 до 65535.');
  return {
    token, baseUrl: url.origin, port, host: values.HOST || '127.0.0.1', miniAppBotUsername, openRouterApiKey, openRouterModel,
    databasePath: resolve(cwd, values.DATABASE_PATH || './data/unibot.sqlite'),
    caPath: values.MAX_CA_CERT_PATH ? resolve(cwd, values.MAX_CA_CERT_PATH) : null,
  };
}
