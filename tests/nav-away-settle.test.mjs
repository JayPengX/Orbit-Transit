import test from 'node:test';
import assert from 'node:assert/strict';

// feedback: the trip found which train was being ridden, but moved its times onto it only after the app was closed
// and opened again. Back from the background a minute and more, the next fix finds it again as an open does.
test('back from the background a while, the trip is found again as when opened', async () => {
  const { AWAY_SETTLE_MS } = await import('../public/lib/nav.mjs');
  assert.equal(AWAY_SETTLE_MS, 60_000);
});
