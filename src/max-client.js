import https from 'node:https';
import { readFileSync } from 'node:fs';
import { getCACertificates } from 'node:tls';
import { setTimeout as sleep } from 'node:timers/promises';

export function parseApiJson(text) {
  // MAX uses int64 identifiers. Preserve integers outside JS's safe range.
  return JSON.parse(text, (_key, value, context) =>
    typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)
      ? context.source : value);
}

export class MaxClient {
  constructor(config) {
    this.token = config.token;
    this.baseUrl = config.baseUrl;
    const ca = [...getCACertificates('default'), ...getCACertificates('system')];
    if (config.caPath) ca.push(readFileSync(config.caPath, 'utf8'));
    this.agent = new https.Agent({ keepAlive: true, ca, rejectUnauthorized: true });
    this.lastMutation = 0;
    this.mutationQueue = Promise.resolve();
  }

  async request(method, path, query = {}, body, signal) {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query)) {
      if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
    }
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const request = https.request(url, {
        method, agent: this.agent, signal,
        headers: {
          ...(this.token ? { Authorization: this.token } : {}),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => {
          text += chunk;
          if (text.length > 8_000_000) request.destroy(Object.assign(new Error('Response too large'), { code: 'INVALID_RESPONSE' }));
        });
        response.on('error', reject);
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(Object.assign(new Error('MAX API error'), { code: 'API_ERROR', status: response.statusCode }));
            return;
          }
          try {
            const result = text ? parseApiJson(text) : {};
            if (result.success === false) throw Object.assign(new Error('MAX API error'), { code: 'API_ERROR' });
            resolve(result);
          } catch (error) {
            reject(Object.assign(new Error('Invalid MAX response'), { code: error.code || 'INVALID_RESPONSE' }));
          }
        });
      });
      // Absolute deadline, including DNS/connect/handshake and the polling wait.
      const timer = setTimeout(() => request.destroy(Object.assign(new Error('Request timeout'), { code: 'ETIMEDOUT' })), 45_000);
      request.on('close', () => clearTimeout(timer));
      request.on('error', reject);
      request.end(payload);
    });
  }

  mutate(method, path, query, body) {
    // Serialize writes; also stay below the documented per-dialog 2/s limit.
    const operation = this.mutationQueue.then(async () => {
      await sleep(Math.max(0, 550 - (Date.now() - this.lastMutation)));
      this.lastMutation = Date.now();
      return this.request(method, path, query, body);
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }
  getUpdates(marker, signal) {
    return this.request('GET', '/updates', { marker, timeout: 30, limit: 100,
      types: 'bot_started,message_created,message_callback' }, undefined, signal);
  }
  sendMessage(userId, text, buttons = []) {
    return this.mutate('POST', '/messages', { user_id: userId, disable_link_preview: true }, {
      text, attachments: buttons.length ? [{ type: 'inline_keyboard', payload: { buttons } }] : [],
    });
  }
  deleteMessage(messageId) { return this.mutate('DELETE', '/messages', { message_id: messageId }); }
  answerCallback(callbackId) {
    // /answers updates the clicked message. An empty {} is not a useful answer
    // and can be rejected with HTTP 400. Keep its keyboard until replacement.
    return this.mutate('POST', '/answers', { callback_id: callbackId }, {
      message: { text: 'Открываю раздел…', notify: false },
    });
  }
  close() { this.agent.destroy(); }
}
