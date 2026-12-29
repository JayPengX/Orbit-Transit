// A trip under way changed, and the way on from its stops (12-29): found whole before anything is
// put in, null when it can't be, and never a long walk in the planner's place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, off, start, busTrip, pos, tick, T } from './navsim.mjs';
const { hop, laterOf, findEdit, findOff } = await import('../public/lib/nav-edit.mjs');
const nav = await import('../public/lib/nav.mjs');

const A = { name: '示範公園', lat: 23.5, lon: 120.9 };
const at = (n, e, name) => ({ name, ...off(A, n, e) });
const way = (from, to, t, min = 10) => ({ dep: t, arr: t + min * 60e3, top: true, tags: ['推薦'], legs: [{ mode: 'bus', short: '5608', from, to, dep: t, arr: t + min * 60e3, dur: min * 60 }] });
const ask = async (from, to, t) => ({ plans: [way(from, to, t)] });
const none = async () => {
  throw new Error('429');
};
const keep = async (from, places, t) => places.map((p, k) => ({ dep: t + k * 6e5, arr: t + (k + 1) * 6e5, legs: [{ mode: 'bike', kept: true, from, to: p, dep: t + k * 6e5, arr: t + (k + 1) * 6e5, dur: 600 }] }));

test('nothing found further than a walk: null, never a walk of kilometres; next door on foot', async () => {
  assert.equal(await hop(A, at(6000, 0, '示範高中'), T(8), { ask: none }), null);
  assert.equal((await hop(A, at(1200, 0, '示範高中'), T(8), { ask: none })).legs[0].mode, 'walk');
  assert.equal((await hop(A, at(200, 0, '示範高中'), T(8), { ask })).legs[0].mode, 'walk');
  assert.equal((await hop(A, at(6000, 0, '示範高中'), T(8), { ask })).legs[0].short, '5608');
});

test('the way on from a stop: by the bike left there when it’s kept, else as planned; one stretch unread, none of it', async () => {
  const p = { dest: A, legs: [], arr: T(9), then: [at(5000, 0, '示範國中'), at(9000, 0, '示範車站')] };
  assert.equal((await laterOf(p, { ask: none, keep, parked: true }))[0].legs[0].kept, true);
  const l = await laterOf(p, { ask, keep });
  assert.deepEqual(l.map(q => q.dep), [T(9), T(9, 10)]);
  assert.equal(await laterOf(p, { ask: none, keep }), null);
});

test('an edit is only found, the trip untouched: places after this one, off elsewhere on a ride, or from here', async () => {
  const { plan, st } = busTrip();
  clock.set(plan.legs[1].dep + 60e3);
  const was = JSON.stringify(plan);
  const n = { plan, i: 1, phase: 'on', here: st[1], ride: { stops: st, i: 1, j: 5 }, from: 2, stopAt: k => plan.legs[1].dep + k * 60e3 };
  const dest = plan.dest || plan.legs.at(-1).to;
  const far = { name: '示範車站', ...off(st[3], 100, 0) };
  const after = await findEdit(n, [dest, at(9000, 0, '示範國中')], { ask, keep });
  assert.equal(after.how, 'after');
  assert.equal(after.later.length, 1);
  const o = await findEdit(n, [far], { ask, keep });
  assert.equal(o.how, 'off');
  assert.equal(o.k, 3, 'off at the stop beside it');
  const w = await findEdit({ ...n, i: 0, phase: 'before' }, [at(8000, 0, '示範國中')], { ask, keep });
  assert.equal(w.how, 'new');
  assert.equal(w.plan.dest.name, '示範國中');
  assert.equal(await findEdit({ ...n, i: 0, phase: 'before' }, [at(8000, 0, '示範國中')], { ask: none, keep }), null);
  assert.equal(await findOff(n, at(8000, 0, '示範國中'), [], { ask: none, keep }, 4), null);
  assert.equal(JSON.stringify(plan), was);
});

test('there at a stop with places after it: on at once, not after the six seconds an ending stays up', () => {
  const O = { name: 'Home', ...off(A, 0, -300) };
  const plan = { dep: T(8), arr: T(8, 5), tags: [], dest: A, legs: [{ mode: 'walk', from: O, to: A, dep: T(8), arr: T(8, 5), dur: 300, dist: 300 }] };
  const go = then => {
    clock.set(T(8, 4));
    const { ends } = start({ ...structuredClone(plan), then });
    pos(off(A, 0, -20));
    clock.add(5000);
    pos(off(A, 0, -5));
    tick(1000);
    pos(off(A, 0, -4));
    tick(1000);
    return ends.length;
  };
  assert.equal(go([at(5000, 0, '示範國中')]), 1);
  assert.equal(go(undefined), 0);
  nav.stopNav();
});

test('復原: the trip as it was, on the step you were at', () => {
  const { plan } = busTrip();
  clock.set(plan.dep);
  start(plan);
  const end = plan.legs.at(-1).to.name;
  const snap = nav.navSnap();
  nav.navRest([{ mode: 'walk', from: A, to: A, dep: T(9), arr: T(9, 5), dur: 300 }], 1);
  assert.equal(snap.plan.legs.length, 3);
  assert.deepEqual([snap.i, snap.phase, snap.reached], [0, 'before', 0]);
  assert.equal(snap.plan.legs.at(-1).to.name, end);
  nav.stopNav();
});
