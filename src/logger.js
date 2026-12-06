// Deliberately never log raw errors, requests, tokens, user IDs or message text.
const codes = new Set(['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN', 'CERT_HAS_EXPIRED', 'ECONNRESET', 'ECONNREFUSED',
  'ENOTFOUND', 'ETIMEDOUT', 'EACCES', 'EPERM', 'ABORT_ERR', 'API_ERROR', 'INVALID_RESPONSE', 'ERR_SQLITE_ERROR']);
export function logError(label, error) {
  const code = codes.has(error?.code) ? error.code : 'UNKNOWN';
  const status = Number.isInteger(error?.status) ? ` HTTP ${error.status}` : '';
  console.error(`[ERROR] ${label} (${code}${status})`);
}
