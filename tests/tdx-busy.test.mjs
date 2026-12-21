// The proxy's TDX share spent (TDX_BUSY: its minute or its month) is said at
// once and not asked again 1.5 s later, which says the same: a trip with a
// few such reads waited seconds on nothing (feedback: "too slow"). Any
// other failure is still asked once more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useSession, tdx, config } from '../public/lib/api.mjs';

useSession({ ensureToken: async () => 'dev' });
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('a TDX_BUSY answer is not asked again', async () => {
  const was = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => (n++, answer(429, { code: 'TDX_BUSY' }));
  try {
    const t = Date.now();
    await assert.rejects(tdx('basic/v2/Bus/Alert/City/Test?x=1'), e => e.code === 'TDX_BUSY');
    assert.equal(n, 1);
    assert.ok(Date.now() - t < 1000, 'no wait');
  } finally {
    globalThis.fetch = was;
  }
});

test('another failure is still asked once more', async () => {
  const was = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => (++n === 1 ? answer(502, { code: 'TDX_FAILED' }) : answer(200, { ok: 1 }));
  try {
    assert.deepEqual(await config(), { ok: 1 });
    assert.equal(n, 2);
  } finally {
    globalThis.fetch = was;
  }
});
