import { loadConfig } from '../src/config.js';
import { MaxClient } from '../src/max-client.js';
import { logError } from '../src/logger.js';

let client;
try {
  // No token is required or transmitted during a TLS diagnostic.
  client = new MaxClient({ ...loadConfig(process.env, process.cwd(), false), token: undefined });
  try { await client.request('GET', '/me'); }
  catch (error) { if (error.status !== 401 && error.status !== 403) throw error; }
  console.info('TLS OK: secure HTTPS connection established (unauthenticated request).');
} catch (error) {
  logError('TLS check failed', error);
  console.error('Use a trusted PEM bundle in MAX_CA_CERT_PATH or install the required CA in the OS trust store. See README.');
  process.exitCode = 1;
} finally { client?.close(); }
