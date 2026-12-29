import { test } from 'node:test';
import assert from 'node:assert/strict';

// feedback, 外縣市 → 示範麵店 → 示範公園: "after that destination it's all
// straight line", and the stop on the way had no mark. tab-map.mjs needs a
// browser; these parts are read from its source.
const src = (await import('node:fs')).readFileSync(new URL('../public/lib/tab-map.mjs', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('// The roads found for a walk or a ride'), src.indexOf('// A leg\'s way on the map'));
const make = new Function('card', 'restOf', 'TRACK_V', `${body}\nreturn { tripLegs, needsRoad, knownRoad, roadsKnown, roadKey };`);
const P = (name, lat, lon) => ({ name, lat, lon });
const shop = P('示範麵店', 23.4666, 120.892), dock = P('示範二公園', 23.46769, 120.89037), park = P('示範公園', 23.48386, 120.8829), home = P('示範公園', 23.48386, 120.8829);
const first = { legs: [{ mode: 'walk', from: P('', 23.4648, 120.8921), to: shop, dist: 230 }] };
const after = { legs: [{ mode: 'walk', from: shop, to: dock, dist: 252 }, { mode: 'bike', from: dock, to: park, dist: 2624 }, { mode: 'walk', from: park, to: home, dist: 250 }] };

test('navigating, the legs after a stop are the trip’s too, and drawn straight they ask for their roads', () => {
  const { tripLegs, needsRoad } = make(null, () => null, 2);
  const legs = tripLegs({ ...first, later: [after] });
  assert.equal(legs.length, 4);
  assert.deepEqual(legs.filter(needsRoad).map(l => l.mode), ['walk', 'walk', 'bike', 'walk']);
});

test('on the plans card, the stretches planned on from a way are its legs too', () => {
  const card = { plans: [first] };
  const { tripLegs } = make(card, (c, p) => (c === card && p === first ? [after] : null), 2);
  assert.equal(tripLegs(first).at(-1).to.name, '示範公園');
});

test('a stretch timed on again (a fresh copy) keeps the road found for it', () => {
  const { knownRoad, roadsKnown, roadKey } = make(null, () => null, 2);
  const ride = after.legs[1];
  roadsKnown.set(roadKey(ride), { poly: 'abc', dist: 2624 });
  const copy = { ...ride, dep: 1, arr: 2 };
  knownRoad(copy);
  assert.equal(copy.road, true);
  assert.equal(copy.poly, 'abc');
});

test('each stop on the way gets its own pin on the map', () => {
  assert.match(src, /id: `stop\$\{k\}`[^\n]*cls: 'dest stop'/);
});

// (12-29: navigating, a bus's line ran dead straight across the map: its stops,
// joined for the map to show something, were taken for its road.)
test('a bus drawn stop to stop still asks for its road; once it has one, not again', () => {
  const { needsRoad } = make(null, () => null, 2);
  const bus = { mode: 'bus', from: shop, to: park, path: [[shop.lat, shop.lon], [park.lat, park.lon]] };
  assert.ok(needsRoad({ ...bus, thru: true }));
  assert.ok(!needsRoad(bus));
  assert.ok(!needsRoad({ ...bus, thru: true, poly: 'abc' }));
});
