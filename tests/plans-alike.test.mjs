// Jay 11-29: two plans with the same card (walk 7, bus 1, YouBike 11), one a minute later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unlike } from '../public/lib/plan.mjs';

const T = Date.parse('2026-11-29T17:45:00+08:00');
const m = k => T + k * 60_000;
const plan = (arr, walk, bikeTo) => ({
  arr: m(arr), walk,
  legs: [
    { mode: 'walk', dep: m(0), arr: m(7), dur: 420, to: { name: '站' } },
    { mode: 'bus', short: '1', dep: m(8), arr: m(10) },
    { mode: 'bike', dep: m(11), arr: m(22), dur: 660, to: { name: bikeTo } }
  ]
});

test('plans alike on their cards are one: the one there first', () => {
  const a = plan(23, 1400, 'A');
  const b = plan(24, 1100, 'B');
  assert.deepEqual(unlike([b, a]), [a]);
  // Another departure is another plan.
  const c = { ...a, legs: a.legs.map((l, i) => (i === 1 ? { ...l, dep: m(18) } : l)) };
  assert.equal(unlike([a, c]).length, 2);
});
