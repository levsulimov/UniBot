import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { MaxClient, parseApiJson } from '../src/max-client.js';
import { loadConfig } from '../src/config.js';
import { logError } from '../src/logger.js';

test('int64 IDs and markers are not rounded', () => {
  const result = parseApiJson('{"user_id":9223372036854775801,"marker":9223372036854775802,"small":12}');
  assert.equal(result.user_id, '9223372036854775801');
  assert.equal(result.marker, '9223372036854775802');
  assert.equal(result.small, 12);
});

test('TLS disabling is rejected even in development', () => {
  assert.throws(() => loadConfig({ MAX_BOT_TOKEN: 'test-only', NODE_TLS_REJECT_UNAUTHORIZED: '0' }), /NODE_TLS/);
  assert.throws(() => loadConfig({ MAX_BOT_TOKEN: 'replace-me' }), /MAX_BOT_TOKEN/);
  assert.throws(() => loadConfig({ MAX_BOT_TOKEN: 'test-only', MAX_API_BASE_URL: 'http://example.com' }), /HTTPS/);
});

test('API methods use header auth, correct queries and nested keyboards', async t => {
  const calls = [];
  t.mock.method(https, 'request', (url, options, callback) => {
    const request = new EventEmitter();
    request.end = body => {
      calls.push({ url, options, body: body && JSON.parse(body) });
      queueMicrotask(() => {
        const response = new EventEmitter();
        response.statusCode = 200;
        response.setEncoding = () => {};
        callback(response);
        response.emit('data', '{"success":true,"updates":[],"message":{"body":{"mid":"bot-1"}}}');
        response.emit('end');
        request.emit('close');
      });
    };
    request.destroy = error => request.emit('error', error);
    return request;
  });
  const client = new MaxClient({ token: 'test-only', baseUrl: 'https://platform-api2.max.ru' });
  t.after(() => client.close());
  await client.getUpdates('9223372036854775801');
  await client.sendMessage('42', 'Hello', [[{ type: 'callback', text: 'Start', payload: 'start' }]]);
  await client.deleteMessage('bot-1');
  await client.answerCallback('c-1');
  assert.deepEqual(calls.map(call => call.options.method), ['GET', 'POST', 'DELETE', 'POST']);
  assert.deepEqual(calls.map(call => call.url.pathname), ['/updates', '/messages', '/messages', '/answers']);
  assert.ok(calls.every(call => call.options.headers.Authorization === 'test-only' && !call.url.href.includes('test-only')));
  assert.equal(calls[0].url.searchParams.get('marker'), '9223372036854775801');
  assert.equal(calls[1].url.searchParams.get('user_id'), '42');
  assert.equal(calls[1].body.attachments[0].payload.buttons[0][0].type, 'callback');
  assert.equal(calls[2].url.searchParams.get('message_id'), 'bot-1');
  assert.equal(calls[3].url.searchParams.get('callback_id'), 'c-1');
  // Regression: the old implementation sent {}, causing callback HTTP 400.
  assert.deepEqual(calls[3].body, { message: { text: 'Открываю раздел…', notify: false } });
  assert.equal(client.agent.options.rejectUnauthorized, true);
});

test('logs do not expose raw errors or user text', t => {
  const messages = [];
  t.mock.method(console, 'error', text => messages.push(text));
  logError('MAX polling failed', Object.assign(new Error('secret-token and personal text'), { code: 'untrusted-code-secret' }));
  assert.equal(messages[0], '[ERROR] MAX polling failed (UNKNOWN)');
});

test('HTTP errors, unsuccessful API results and malformed JSON are safe errors', async t => {
  let fixture = { status: 429, body: 'secret in upstream response' };
  t.mock.method(https, 'request', (_url, _options, callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => {
      const response = new EventEmitter();
      response.statusCode = fixture.status;
      response.setEncoding = () => {};
      callback(response);
      response.emit('data', fixture.body);
      response.emit('end');
      request.emit('close');
    });
    return request;
  });
  const client = new MaxClient({ baseUrl: 'https://platform-api2.max.ru' });
  t.after(() => client.close());
  await assert.rejects(client.request('GET', '/updates'), { code: 'API_ERROR', status: 429, message: 'MAX API error' });
  fixture = { status: 200, body: '{"success":false,"message":"secret"}' };
  await assert.rejects(client.request('GET', '/updates'), { code: 'API_ERROR', message: 'Invalid MAX response' });
  fixture = { status: 200, body: '<html>secret</html>' };
  await assert.rejects(client.request('GET', '/updates'), { code: 'INVALID_RESPONSE', message: 'Invalid MAX response' });
});
