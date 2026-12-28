import assert from 'node:assert/strict';
import test from 'node:test';
import { runGrant } from './to-replace/core/grant-retry.mjs';

const conflict = Object.assign(new Error('tuple concurrently updated'), { code: 'XX000' });

test('retries only the failed grant after catalog contention', async () => {
  const waits = [];
  const statement = {};
  let calls = 0;
  const pool = { async query(query) {
    assert.equal(query, statement);
    calls++;
    if (calls === 1) throw conflict;
    if (calls === 2) throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
    return 'done';
  } };
  assert.equal(await runGrant(pool, statement, ms => waits.push(ms)), 'done');
  assert.deepEqual(waits, [100, 200]);
});

test('propagates persistent contention after five attempts', async () => {
  let calls = 0;
  const pool = { async query() { calls++; throw conflict; } };
  await assert.rejects(runGrant(pool, {}, () => {}), conflict);
  assert.equal(calls, 5);
});

test('permission errors and other internal errors are never retried', async () => {
  for (const code of ['42501', 'XX000']) {
    const error = Object.assign(new Error('unrelated failure'), { code });
    const pool = { async query() { throw error; } };
    await assert.rejects(runGrant(pool, {}, () => assert.fail('unexpected retry')), error);
  }
});
