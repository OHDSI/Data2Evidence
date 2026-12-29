import { setTimeout as sleep } from 'node:timers/promises';

// Concurrent schema-wide grants can race on a Postgres catalog row. Each
// pool.query is its own transaction. Never repeat the non-idempotent seed.
export async function runGrant(pool, statement, wait = sleep) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await pool.query(statement);
    } catch (error) {
      const concurrentUpdate = error?.code === 'XX000' && error.message === 'tuple concurrently updated';
      if (attempt >= 5 || (!concurrentUpdate && error?.code !== '40P01')) throw error;
      console.warn(`[d2e-grants] catalog contention on attempt ${attempt}, retrying grant`);
      await wait(100 * attempt);
    }
  }
}
