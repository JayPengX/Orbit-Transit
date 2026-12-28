// A bus is left (and boarded) at the stop that suits the way on from it, not
// only the one a planner chose for a walk (feedback, 12-28, a recurring one:
// the bus ridden on round a 12-minute loop to the stop a little nearer the
// place, then a YouBike back, when getting off before the loop and riding
// from there was the plan). Places, stops, lines and times all made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offElsewhere, onElsewhere, otherStops } from '../public/lib/alight.mjs';
import { withBikes, finish } from '../public/lib/plan.mjs';
import { twAt } from '../public/lib/util.mjs';

const T = hm => twAt('2026-10-05', hm);
const at = (lat, lon) => ({ lat, lon });
// The place, and the line: from 示範總站 far to the south-east, past 示範路口
// (about 1.1 km from the place), then up round 示範飯店 to 示範廳 (about
// 0.95 km, a little nearer) and on to 示範車站.
const PLACE = { name: '示範家', lat: 23.6, lon: 120.7 };
const S = {
  start: { uid: 'S0', name: '示範總站', ...at(23.545, 120.775) },
  mid: { uid: 'S1', name: '示範中學', ...at(23.57, 120.74) },
  cross: { uid: 'S2', name: '示範路口', ...at(23.5949, 120.709) },
  hotel: { uid: 'S3', name: '示範飯店', ...at(23.603, 120.7109) },
  hall: { uid: 'S4', name: '示範廳', ...at(23.6081, 120.6969) },
  end: { uid: 'S5', name: '示範車站', ...at(23.6226, 120.6935) }
};
const ORDER = ['start', 'mid', 'cross', 'hotel', 'hall', 'end'];
const way = (keys, dir) => ({ dir, headsign: '示範車站', stops: keys.map(k => S[k]) });
const sched = (keys, dir, times) => [{ Direction: dir, Timetables: [{ StopTimes: keys.map((k, i) => ({ StopUID: S[k].uid, DepartureTime: times[i] })) }] }];
// The loop takes 12 minutes (示範路口 17:28, 示範廳 17:40).
const OUT = { i: 0, w: way(ORDER, 0), sched: sched(ORDER, 0, ['17:00', '17:12', '17:28', '17:32', '17:40', '17:47']) };
const BACK_ORDER = [...ORDER].reverse();
const BACK = { i: 1, w: way(BACK_ORDER, 1), sched: sched(BACK_ORDER, 1, ['07:08', '07:15', '07:21', '07:27', '07:35', '07:43']) };

// YouBike at each of the stops near the place, and at the place.
const BIKES = [
  { uid: 'b1', name: '示範路口站', lat: 23.5951, lon: 120.7088, bikes: 6, ebike: 0, ret: 6, ok: true },
  { uid: 'b2', name: '示範廳站', lat: 23.6077, lon: 120.6972, bikes: 6, ebike: 0, ret: 6, ok: true },
  { uid: 'b3', name: '示範家站', lat: 23.6004, lon: 120.7006, bikes: 4, ebike: 0, ret: 9, ok: true }
];
const pt = s => ({ name: s.name, lat: s.lat, lon: s.lon });
const walk = (a, b, dep, m) => ({ mode: 'walk', from: pt(a), to: pt(b), dist: Math.round(m * 1.3), dur: Math.round((m * 1.3 * 60) / 83), dep, arr: dep + Math.round((m * 1.3 * 60) / 83) * 1000 });
const busLeg = (from, to, dep, arr, x, i) => ({ mode: 'bus', name: '晨光9號', short: '晨光9號', from: pt(from), to: pt(to), dep, arr, dur: (arr - dep) / 1000, route: { uid: 'XX0009', city: 'Demo', dir: x.w.dir, stopUID: x.w.stops[i].uid } });

// The planner's plan home: on at 示範總站, off at 示範廳 (the nearest stop
// on foot), and the walk from there.
const homePlan = () =>
  finish({ src: 'google', legs: [busLeg(S.start, S.hall, T('17:00'), T('17:40'), OUT, 0), walk(S.hall, PLACE, T('17:40'), 949)] });
const offAt = p => p.legs.filter(l => l.mode === 'bus').at(-1).to.name;
const onAt = p => p.legs.find(l => l.mode === 'bus').from.name;

test('the bus is left before its loop when the way on is a YouBike from either stop', () => {
  const moved = offElsewhere(homePlan(), PLACE, OUT, { bike: true });
  assert.equal(moved.length >= 1, true);
  assert.equal(offAt(moved[0]), '示範路口');
  // Timed as a share of the plan's own ride (the planner's 40 minutes): 28 of them to 示範路口.
  assert.equal(moved[0].legs[0].arr, T('17:28'));
  // Never offered a stop past the place, or one far from it.
  assert.ok(moved.every(p => !['示範車站', '示範總站', '示範中學'].includes(offAt(p))));
});

test('ranked with the bikes: off at 示範路口 and ridden home, not round the loop and ridden back', () => {
  const now = T('16:55');
  const before = withBikes([homePlan()], S.start, PLACE, BIKES, now);
  // (What the planner's plan alone gives: the loop's far stop. The bug, kept in view.)
  assert.equal(offAt(before.find(p => p.top)), '示範廳');
  const after = withBikes([homePlan(), ...offElsewhere(homePlan(), PLACE, OUT, { bike: true })], S.start, PLACE, BIKES, now);
  const best = after.find(p => p.top);
  assert.equal(offAt(best), '示範路口');
  assert.ok(best.legs.some(l => l.mode === 'bike'), 'ridden from there');
  assert.ok(best.arr < before.find(p => p.top).arr - 5 * 60_000, 'and home minutes sooner');
});

test('on foot too: a longer walk from before the loop beats 12 minutes round it and a walk', () => {
  const moved = offElsewhere(homePlan(), PLACE, OUT, { bike: false });
  assert.equal(offAt(moved[0]), '示範路口');
  assert.equal(moved[0].legs.at(-1).mode, 'walk');
  assert.ok(moved[0].arr < homePlan().arr);
});

test('a place by the far stop: the bus is ridden to it, never left early for a long ride', () => {
  const near = { name: '示範廳旁', lat: 23.6078, lon: 120.6975 };
  const p = finish({ src: 'google', legs: [busLeg(S.start, S.hall, T('17:00'), T('17:40'), OUT, 0), walk(S.hall, near, T('17:40'), 60)] });
  assert.deepEqual(offElsewhere(p, near, OUT, { bike: true }), []);
});

test('the morning the other way: on at 示範路口 by bike, later on the same bus, not walked to 示範廳 for it', () => {
  // Board at 示範廳 (07:15, a walk of 949 m), or 示範路口 (07:27, the same bus 12 minutes on).
  const p = finish({ src: 'google', legs: [walk(PLACE, S.hall, T('07:03'), 949), busLeg(S.hall, S.start, T('07:15'), T('07:43'), BACK, 1)] });
  const moved = onElsewhere(p, PLACE, BACK, { bike: true });
  assert.equal(onAt(moved[0]), '示範路口');
  const bus = moved[0].legs.find(l => l.mode === 'bus');
  assert.equal(bus.dep, T('07:27'));
  assert.equal(bus.arr, T('07:43'), 'the same bus, in when it was');
  assert.equal(bus.route.stopUID, 'S2');
  const list = withBikes([p, ...moved], PLACE, S.start, BIKES, T('08:00'), { by: 'arrive', deadline: T('08:00'), clock: T('06:50') });
  const best = list.find(x => x.top);
  assert.equal(onAt(best), '示範路口');
  assert.ok(best.dep > T('07:10'), 'leaving later than the walk to 示範廳 would');
});

test('otherStops asks each line once and gives only the moved plans', async () => {
  let asks = 0;
  const way = async () => (asks++, OUT);
  const out = await otherStops([homePlan(), homePlan()], S.start, PLACE, { bike: true, way });
  assert.equal(asks, 1);
  assert.ok(out.length >= 1 && out.every(p => offAt(p) !== '示範廳' || onAt(p) !== '示範總站'));
  assert.equal(new Set(out.map(p => p.legs.map(l => `${l.from.name}>${l.to.name}`).join('|'))).size, out.length, 'once each');
});
