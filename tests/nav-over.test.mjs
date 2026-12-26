// Off the bus with the phone locked, the trip was still there at the next look
// (Jay 12-26): a web app hears nothing locked. Asked on coming back, by the time
// and where you are: there, gone on elsewhere, or a bus that's only late.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pos, off, tick, start, busTrip, show, log } from './navsim.mjs';
const nav = await import('../public/lib/nav.mjs');
const MIN = 60_000;
const flush = async () => {
  for (let n = 0; n < 30; n++) await new Promise(r => setImmediate(r));
};
// On the bus when last seen, the phone locked; back `late` minutes after it was to end, at `at`.
async function back(t, late, at, { plan = t.plan, fixes = 2 } = {}) {
  clock.set(plan.legs[0].dep);
  const on = plan.legs.findIndex(l => l.mode === 'bus');
  const r = start(plan, { resume: { i: on, reached: on, phase: 'on', at: plan.legs[on].dep } });
  r.st.ride.set(on, t.rs);
  clock.set(plan.legs[on].dep + 2 * MIN);
  pos(off(t.st[t.rs.i], 0, 500));
  document.visibilityState = 'hidden';
  r.st.onShow();
  clock.set(plan.arr + late * MIN);
  document.visibilityState = 'visible';
  r.st.onShow();
  for (let n = 0; n < fixes; n++) {
    pos(at);
    await flush();
    tick(3000);
  }
  return r;
}

test('back at the place after the trip’s time: arrived, and it ends by itself', async () => {
  const t = busTrip();
  const r = await back(t, 25, off(t.plan.dest, 30, 60), { fixes: 1 });
  assert.equal(r.st.done, true);
  tick(8000);
  assert.equal(r.ends.length, 1);
  assert.equal(r.ends[0].arrived, 'Dest');
  assert.equal(nav.navigating(), false);
  assert.equal(nav.savedNav(), null, 'nothing left to take up again');
});

test('gone on elsewhere: ended, no arrival said, no later bus taken', async () => {
  const t = busTrip();
  const arr = t.plan.arr;
  const r = await back(t, 35, off(t.plan.dest, 3000, 0));
  assert.deepEqual(r.ends, [{ over: true }]);
  assert.equal(t.plan.arr, arr);
  assert.equal(nav.navigating(), false);
});

test('a trip ending at its bus stop, walked on from: ended ten minutes on', async () => {
  const t = busTrip();
  t.plan.legs.pop();
  t.plan.arr = t.plan.legs.at(-1).arr;
  t.plan.dest = { ...t.plan.legs.at(-1).to };
  const r = await back(t, 12, off(t.plan.dest, 700, 0));
  assert.deepEqual(r.ends, [{ over: true }]);
});

test('the bus only late, still on it: the trip goes on', async () => {
  const t = busTrip();
  const r = await back(t, 20, off(t.st[t.rs.i], 0, 700));
  assert.equal(r.ends.length, 0);
  assert.ok(nav.navigating() && !r.st.done);
  assert.equal(show(r.st).phase, 'on');
});

test('the app open all along, still 200 m short: ended once you have stood there, not while walking', async () => {
  const t = busTrip({ walk2N: 400 });
  const { plan } = t;
  clock.set(plan.legs[2].dep);
  const r = start(plan, { resume: { i: 2, reached: 2, phase: 'before', at: clock.get() } });
  clock.set(plan.arr + 11 * MIN);
  for (let m = 290; m >= 200; m -= 10) {
    pos(off(plan.dest, -m, 0));
    await flush();
    tick(10_000);
  }
  assert.ok(!r.st.done, 'walking');
  for (let n = 0; n < 20 && !r.st.done; n++) {
    pos(off(plan.dest, -200, n % 3));
    await flush();
    tick(12_000);
  }
  assert.ok(r.st.done || !nav.navigating(), 'stood there');
});

test('by the rules alone', () => {
  const { plan, st, rs } = busTrip();
  const at = (late, p, x = plan) => nav.tripOver(x, 1, p, x.arr + late * MIN);
  const home = off(plan.dest, 100, 0);
  const far = off(plan.dest, 5000, 0);
  assert.equal(at(5, home), '', 'just past it: the usual arrival');
  assert.equal(at(11, home), 'there');
  assert.equal(at(20, far), '');
  assert.equal(at(31, far), 'away');
  assert.equal(at(31, far, { ...plan, then: [{ name: 'Next' }] }), '', 'places after it: the day goes on');
  assert.equal(at(40, st[rs.i]), '', 'still at the stop, waiting');
  assert.equal(at(50, st[rs.i]), 'away');
  assert.equal(at(31, null), '');
});
