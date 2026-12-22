// A walk on screen as soon as Google's is in (api.mjs askWalks): OpenStreetMap's router, asked
// beside it, timed out a third of the time at 8 s (D1 sources, 12-22), and the screen waited for
// both. It gets OSM_GRACE_MS after Google's answer; a shorter walk it gives later is the one
// kept from then on, so each walk is still the shorter of the two (feedback).
import test from 'node:test';
import assert from 'node:assert/strict';

const answer = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

test("a walk is Google's as soon as it's in; OpenStreetMap's, shorter and later, is kept for next time", async () => {
  const api = await import('../public/lib/api.mjs');
  const from = { lat: 23.489, lon: 120.919 };
  const to = { name: '站', lat: 23.487, lon: 120.918 };
  const was = globalThis.fetch;
  let osmIn;
  const osmCame = new Promise(r => (osmIn = r));
  globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/transit/walk')) return answer({ walks: [{ dist: 480, dur: 400 }], src: 'google' });
    if (u.pathname.includes('/table/v1/')) {
      await new Promise(r => setTimeout(r, api.OSM_GRACE_MS + 300));
      setTimeout(osmIn, 0);
      return answer({ distances: [[0, 300]], sources: [{ distance: 0 }], destinations: [{ distance: 0 }, { distance: 0 }] });
    }
    return new Response('', { status: 503 });
  };
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const t0 = Date.now();
    const [w] = await api.walksTo(from, [to]);
    const took = Date.now() - t0;
    assert.equal(w.dist, 480, "Google's walk");
    assert.ok(took < api.OSM_GRACE_MS + 250, `not waited past the grace (${took} ms)`);
    await osmCame;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(api.walkKnown(from, to).dist, 300, 'the shorter walk kept once it came');
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});

test("a walk Google didn't give waits for OpenStreetMap's, as before", async () => {
  const api = await import('../public/lib/api.mjs');
  const from = { lat: 23.479, lon: 120.909 };
  const to = { name: '站', lat: 23.477, lon: 120.908 };
  const was = globalThis.fetch;
  globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/transit/walk')) return answer({ walks: [null], src: 'google' });
    if (u.pathname.includes('/table/v1/')) {
      await new Promise(r => setTimeout(r, api.OSM_GRACE_MS + 200));
      return answer({ distances: [[0, 350]], sources: [{ distance: 0 }], destinations: [{ distance: 0 }, { distance: 0 }] });
    }
    return new Response('', { status: 503 });
  };
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const [w] = await api.walksTo(from, [to]);
    assert.equal(w.dist, 350, "OpenStreetMap's walk, waited for");
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});
