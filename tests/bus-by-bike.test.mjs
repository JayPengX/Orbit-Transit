// A line whose stop is a short YouBike ride away is in the list from where
// you stand, not only once you've come near its stop (feedback, 12-30, a
// recurring one: standing at a back gate the direct bus wasn't offered, only
// another line with a wait; near the stop it was there again). The stops
// were looked for within a walk only, and a ride put in after. Places, lines
// and times all made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../public/lib/api.mjs';
import { busLink } from '../public/lib/live.mjs';
import { useWhere } from '../public/lib/near.mjs';
import { withBikes } from '../public/lib/plan.mjs';
import { twAt } from '../public/lib/util.mjs';

const T = hm => twAt('2027-03-03', hm);
const LAT = 24.1984;
const LON = 121.3284;
// The place is 9 km north; the line runs from 示範總站, by 示範火車站 and 示範路口, up to it.
const PLACE = { name: '示範家', lat: LAT + 0.081, lon: LON };
const STOPS = {
  DEM1: ['示範火車站', LAT, LON],
  DEM2: ['示範路口', LAT + 0.004, LON + 0.004],
  DEM3: ['示範家口', PLACE.lat, PLACE.lon + 0.0015]
};
const min = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
const run = (...times) => [127, times.map(min)];
const PACK = { stops: STOPS, routes: [{ uid: 'HSZ0008', name: '晨光8號', ways: [['HSZ0008', '', 0, Object.keys(STOPS)]], sched: [['HSZ0008', 0, Object.keys(STOPS), [run('17:12', '17:15', '17:40'), run('18:12', '18:15', '18:40')], []]] }] };
// YouBike by the stops, the place, and where you may be.
const bike = (uid, lat, lon) => ({ uid, name: `${uid}站`, lat, lon, bikes: 6, ebike: 0, ret: 6, ok: true });
const south = m => ({ name: '', lat: LAT - m / 111_195, lon: LON });

async function direct(from, ride) {
  const was = globalThis.fetch;
  const cells = {};
  for (let i = 1205; i <= 1218; i++) for (let j = 6063; j <= 6069; j++) cells[`${i}_${j}`] = [0];
  globalThis.fetch = async url => new Response(JSON.stringify(new URL(url).pathname.endsWith('/bus/Hsinchu.json') ? PACK : []), { headers: { 'Content-Type': 'application/json' } });
  useWhere({ cell: 0.02, packs: ['Hsinchu'], cells });
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    return await busLink(from, PLACE, T('17:00'), { fromM: 900, toM: 1100, now: T('14:00'), ride });
  } finally {
    globalThis.fetch = was;
    useWhere(null);
    api.useSession(null);
  }
}
const list = (plans, from) => withBikes(plans, from, PLACE, [bike('a', from.lat + 0.0003, from.lon), bike('b', LAT + 0.0003, LON), bike('c', LAT + 0.0043, LON + 0.004)], T('17:00'));
const busOf = p => p.legs.find(l => l.mode === 'bus');

test('from anywhere a short ride from its stop, the bus you can ride to is offered, and it is the same bus', async () => {
  for (const m of [700, 850, 950, 1100, 1300]) {
    const from = south(m);
    const plans = await direct(from, { on: true, off: true });
    const best = list(plans, from).find(p => p.lead && busOf(p));
    assert.ok(best, `${m} m from the stop: in the list`);
    // (On at 示範火車站, or 示範路口 a stop further on: the bus is what counts.)
    assert.equal(busOf(best).arr, T('17:40'), `${m} m from the stop: the 17:12's run, not the bus an hour later`);
    assert.ok(best.legs[0].mode === 'bike' || best.legs[1].mode === 'bike', 'ridden to');
    assert.ok(best.dep >= T('17:00'));
  }
});

test('no station near you: no made-up ride, only the line you can walk to', async () => {
  const far = south(1300);
  const plans = await direct(far, { on: true, off: true });
  assert.deepEqual(withBikes(plans, far, PLACE, [], T('17:00')), []);
  const near = south(700);
  const walked = withBikes(await direct(near, { on: true, off: true }), near, PLACE, [], T('17:00'));
  assert.equal(busOf(walked.find(p => p.lead)).dep, T('17:12'));
});

test('YouBike not allowed: only the stops within a walk', async () => {
  assert.deepEqual(await direct(south(1300), {}), []);
  assert.equal((await direct(south(700), {})).length, 1);
});
