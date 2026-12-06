import { setTimeout as sleep } from 'node:timers/promises';
import { logError } from './logger.js';

export async function processPending(db, bot, logger = logError) {
  // Keep event order when a transient failure occurs. Persist failed events after
  // five attempts so one poison update cannot stop polling for everyone.
  for (const row of db.pending()) {
    try {
      await bot.handle(JSON.parse(row.payload));
      db.complete(row.id);
    } catch (error) {
      logger('Failed to process update', error);
      db.fail(row.id);
      return false;
    }
  }
  return true;
}

export async function runPolling({ db, client, bot, signal, health, logger = logError }) {
  let delay = 1000;
  while (!signal.aborted) {
    try {
      if (!await processPending(db, bot, logger)) {
        await sleep(3000, undefined, { signal });
        continue;
      }
      const result = await client.getUpdates(db.marker(), signal);
      if (!Array.isArray(result.updates)) throw Object.assign(new Error('Invalid updates'), { code: 'INVALID_RESPONSE' });
      // Store events and the next cursor atomically BEFORE acknowledging upstream.
      db.enqueueBatch(result.updates, result.marker);
      health.lastPollAt = Date.now();
      db.prune();
      delay = 1000;
      if (!result.updates.length) await sleep(250, undefined, { signal });
    } catch (error) {
      if (signal.aborted) break;
      logger(error?.code === 'ERR_SQLITE_ERROR' ? 'Database error' : 'MAX polling failed', error);
      try { await sleep(delay, undefined, { signal }); } catch { break; }
      delay = Math.min(delay * 2, 30_000);
    }
  }
}
