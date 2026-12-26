// A direct bus is ridden to the stop at the place, never left a stop early to
// walk further because a timetable in whole minutes made that seconds sooner
// (feedback, 2026-12-26). Stops and times made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestStops } from '../public/lib/live.mjs';

// About `m` metres north of the place.
const PLACE = { lat: 23.5, lon: 120.5 };
const north = m => ({ lat: PLACE.lat + m / 111_200, lon: PLACE.lon });
const stop = (uid, m) => ({ uid, name: uid, ...north(m) });
const line = (stops, times) => ({
  ways: [{ dir: 1, stops }],
  sched: [{ Direction: 1, Timetables: [{ StopTimes: stops.map((s, i) => ({ StopUID: s.uid, DepartureTime: times[i] })) }] }]
});
const pick = ({ ways, sched }, on, off, a, b) => {
  const x = bestStops(ways, new Set(on), new Set(off), a, b, sched);
  return x && [ways[0].stops[x.i].uid, ways[0].stops[x.j].uid];
};

test('off at the stop nearest the place, a minute on, not the one before it', () => {
  const l = line([stop('A', 5000), stop('示範銀行', 307), stop('示範車站', 254)], ['16:45', '16:58', '16:59']);
  assert.deepEqual(pick(l, ['A'], ['示範銀行', '示範車站'], north(5000), PLACE), ['A', '示範車站']);
});

test('on at the nearer stop when the bus is there about as soon', () => {
  const l = line([stop('示範車站', 254), stop('示範銀行', 307), stop('B', 5000)], ['16:45', '16:46', '16:59']);
  assert.deepEqual(pick(l, ['示範車站', '示範銀行'], ['B'], PLACE, north(5000)), ['示範車站', 'B']);
});

test('still off early when the bus goes a long way round to the nearer stop', () => {
  const l = line([stop('A', 5000), stop('示範銀行', 307), stop('示範車站', 254)], ['16:45', '16:58', '17:06']);
  assert.deepEqual(pick(l, ['A'], ['示範銀行', '示範車站'], north(5000), PLACE), ['A', '示範銀行']);
});

test('never off before it is on', () => {
  const l = line([stop('示範車站', 254), stop('A', 5000)], ['16:45', '16:59']);
  assert.equal(pick(l, ['A'], ['示範車站'], north(5000), PLACE), null);
});
