// Navigation started half way through a trip (feedback: on the
// train, a plan timed for tomorrow said "16:12 開・1374 分後"): it
// finds where you are, puts the plan on today's clock, and goes on as a trip
// started at its start would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pos, tick, off, T, rental, start, busTrip, show } from './navsim.mjs';
const { shiftDays, trainNow, resumeOf } = await import('../public/lib/nav.mjs');

const DAY = 86_400_000;
const settle = async () => {
  for (let n = 0; n < 50; n++) await new Promise(r => setImmediate(r));
};
// The same trip timed a day later (a time picked already past, a pinned trip's next run).
const tomorrow = plan => {
  for (const l of plan.legs) (l.dep += DAY), (l.arr += DAY);
  plan.dep += DAY;
  plan.arr += DAY;
  return plan;
};

test('shiftDays moves a plan by whole days onto the day you are on it', () => {
  const { plan } = busTrip();
  const dep = plan.legs[1].dep;
  tomorrow(plan);
  assert.equal(shiftDays(plan, 1, dep + 20 * 60_000), -1);
  assert.equal(plan.legs[1].dep, dep);
  assert.equal(shiftDays(plan, 1, dep + 20 * 60_000), 0, 'already today: left');
});

test('started on the bus, the plan timed for tomorrow: on board now, today, never a countdown to tomorrow', async () => {
  const { plan, st } = busTrip();
  const now = plan.legs[1].dep + 25 * 60_000; // a later bus than planned
  tomorrow(plan);
  clock.set(now);
  const { st: s } = start(plan, { here: { ...off(st[1], 0, 700), at: now } });
  await settle();
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
  const l = s.plan.legs[1];
  assert.ok(l.dep <= now && l.arr > now, 'the ride timed around now');
  assert.ok(s.plan.arr - now < 30 * 60_000, 'there within the ride, not a day on');
});

test('at the stop after the bus has gone: on that step today (the next one taken), not the walk, not tomorrow', async () => {
  const { plan, st } = busTrip();
  const now = plan.legs[1].dep + 15 * 60_000;
  tomorrow(plan);
  clock.set(now);
  const { st: s } = start(plan, { here: { ...off(st[1], 20, 0), at: now } });
  await settle();
  assert.equal(s.i, 1);
  assert.equal(s.reached, 1);
  assert.ok(Math.abs(s.plan.legs[1].dep - now) < 3 * 3_600_000, 'today’s departure, not tomorrow’s');
});

// A walk to a YouBike, a ride east, a walk to the bus, the bus.
function bikeTrip() {
  const O = { name: 'Home', lat: 23.5, lon: 120.93 };
  const B1 = { name: 'YouBike A', ...off(O, 0, 100) };
  const B2 = { name: 'YouBike B', ...off(B1, 0, 2000) };
  const S1 = { name: '站1', ...off(B2, 0, 100) };
  const S2 = { name: '站2', ...off(S1, 0, 3000) };
  const t0 = T(8);
  const legs = [
    { mode: 'walk', from: O, to: B1, dep: t0, arr: t0 + 90e3, dur: 90 },
    { mode: 'bike', from: B1, to: B2, dep: t0 + 90e3, arr: t0 + 10 * 60e3, dur: 510 },
    { mode: 'walk', from: B2, to: S1, dep: t0 + 10 * 60e3, arr: t0 + 12 * 60e3, dur: 120 },
    { mode: 'bus', name: '7302', short: '7302', from: S1, to: S2, dep: t0 + 14 * 60e3, arr: t0 + 24 * 60e3, dur: 600, path: [[S1.lat, S1.lon], [S2.lat, S2.lon]] }
  ];
  return { plan: { legs, dep: t0, arr: legs[3].arr, dest: { name: '站2', lat: S2.lat, lon: S2.lon } }, B1 };
}

test('started half way along the YouBike ride, late: on the ride (its timer running), the bus it now misses planned again from its stop', async () => {
  const { plan, B1 } = bikeTrip();
  const now = plan.legs[1].dep + 20 * 60_000;
  tomorrow(plan);
  clock.set(now);
  const { st: s, acts } = start(plan, { here: { ...off(B1, 0, 1000), at: now } });
  await settle();
  assert.deepEqual(show(s), { i: 1, phase: 'before', reached: 1 });
  assert.ok(rental.rental(), 'the bike’s timer started');
  assert.ok(Math.abs(s.plan.legs[3].dep - now) < 3 * 3_600_000, 'today');
  // (No later bus known offline: the rest planned again from the bus's stop.)
  assert.ok(acts.some(([a, x]) => a === 'rest' && x.k === 2), JSON.stringify(acts.map(a => a[0])));
});

test('at the start of a trip planned for tomorrow: left as planned (waited for)', async () => {
  const { plan, O } = busTrip();
  const now = plan.dep - 3 * 3_600_000;
  tomorrow(plan);
  clock.set(now);
  const dep = plan.dep;
  const { st: s } = start(plan, { here: { ...O, at: now } });
  await settle();
  assert.equal(s.i, 0);
  assert.equal(s.plan.dep, dep);
});

test('looking at a step ahead, left alone: back on the step you are at after 20 s', async () => {
  const { plan, O } = busTrip();
  clock.set(plan.dep);
  const { st: s } = start(plan, { here: { ...O, at: plan.dep } });
  await settle();
  s.go(2);
  s.lookAt = clock.get();
  tick(21_000);
  assert.equal(s.i, 0);
});

// A branch line east: 雲谷 (A), 晴川 (B), 石泉 (C), 青嵐 (D), 2 km apart.
const line = (() => {
  const A = { lat: 23.56, lon: 120.81 };
  return ['A', 'B', 'C', 'D'].map((k, n) => ({ key: `tra:${k}`, sys: 'tra', name: k, ...off(A, 0, -n * 2000) }));
})();
const run = (no, t0) => ({ sys: 'tra', no, type: '區間', stops: line.map((s, n) => ({ st: s.key, arr: t0 + n * 4 * 60e3, dep: t0 + n * 4 * 60e3 + 30e3 })) });

test('trainNow: the train you are on is today’s run nearest you on the line (its live delay counted), not the one planned', () => {
  const t0 = T(17, 10);
  const trips = [run('9925', T(16, 12)), run('9929', t0), run('9933', T(17, 40))];
  const leg = { mode: 'tra', from: line[0], to: line[3], dep: T(16, 12), train: { no: '9925' } };
  // 17:16, between 晴川 and 石泉 by 9929's timetable.
  const here = off(line[1], 0, -900);
  const t = trainNow(trips, line, leg, here, new Map(), T(17, 16));
  assert.equal(t?.train.no, '9929');
  // 9929 running 6 minutes late: at 17:16 it's just reaching 晴川 — still the nearest.
  const late = trainNow(trips, line, leg, off(line[1], 0, -100), new Map([['9929', { delay: 6 }]]), T(17, 16));
  assert.equal(late?.train.no, '9929');
  assert.equal(late.delay, 6);
  // Nowhere near any train running: none.
  assert.equal(trainNow(trips, line, leg, off(line[1], 5000, 0), new Map(), T(17, 16)), null);
});

// A case: a trip planned for 16:00
// (walk, YouBike to 雲谷, 區間 9925 16:12 to 青嵐, 區間 9954 16:43 on to
// 月港, walk, YouBike, walk), timed for tomorrow, started on board a later
// train between 晴川 and 石泉.
test('started on a moving train (霧溪線 near 晴川 at 17:18, the plan timed for tomorrow): on today’s 9931 it’s on, the change at 青嵐 moved to the next train, there today', async () => {
  const { useRail } = await import('../public/lib/nav.mjs');
  const A = { lat: 23.5618, lon: 120.8053 };
  const sts = ['雲谷', '晴川', '石泉', '青嵐', '月港'].map((name, n) => ({ key: `tra:${n}`, sys: 'tra', name, ...off(A, n * 1400, -n * 1400) }));
  const S = n => ({ name: sts[n].name, lat: sts[n].lat, lon: sts[n].lon });
  // A train calling at stations a..b, 4 minutes apart, leaving the first at t0.
  const run = (no, a, b, t0) => ({ sys: 'tra', no, type: '區間', stops: sts.slice(a, b + 1).map((s, n) => ({ st: s.key, arr: t0 + n * 4 * 60e3 - 30e3, dep: t0 + n * 4 * 60e3 })) });
  const at = (h, m) => T(h, m) + 3 * DAY;
  const trips = [run('9925', 0, 3, at(16, 12)), run('9931', 0, 3, at(17, 12)), run('9954', 3, 4, at(16, 43)), run('1760', 3, 4, at(17, 43))];
  useRail({ dayTrips: async () => trips, railStations: async () => sts, traLive: async () => new Map([['9931', { delay: 1, st: 'tra:1', status: 2 }]]) });
  const home = { name: 'Home', ...off(A, -800, 300) };
  const bk = { name: 'YouBike 示範高中', ...off(A, -700, 250) };
  const dest = { name: '星城', ...off(sts[4], 900, 600) };
  const bk2 = { name: 'YouBike 月港站', ...off(sts[4], 50, 30) };
  const bk3 = { name: 'YouBike 星城', ...off(dest, -150, 0) };
  const t = (h, m) => at(h, m) + DAY; // tomorrow
  const path = (a, b) => sts.slice(a, b + 1).map(s => [s.lat, s.lon]);
  const legs = [
    { mode: 'walk', from: home, to: bk, dep: t(15, 57), arr: t(15, 58), dur: 60 },
    { mode: 'bike', from: bk, to: { name: 'YouBike 雲谷站', ...off(A, -40, 0) }, dep: t(15, 58), arr: t(16, 4), dur: 360 },
    { mode: 'walk', from: { name: 'YouBike 雲谷站', ...off(A, -40, 0) }, to: S(0), dep: t(16, 4), arr: t(16, 5), dur: 60 },
    { mode: 'tra', name: '區間', short: '區間 9925', train: { no: '9925', type: '區間' }, from: S(0), to: S(3), dep: t(16, 12), arr: t(16, 24) - 30e3, dur: 690, path: path(0, 3) },
    { mode: 'tra', name: '區間', short: '區間 9954', train: { no: '9954', type: '區間' }, from: S(3), to: S(4), dep: t(16, 43), arr: t(16, 47) - 30e3, dur: 210, path: path(3, 4) },
    { mode: 'walk', from: S(4), to: bk2, dep: t(16, 47), arr: t(16, 48), dur: 60 },
    { mode: 'bike', from: bk2, to: bk3, dep: t(16, 48), arr: t(17, 3), dur: 900 },
    { mode: 'walk', from: bk3, to: dest, dep: t(17, 3), arr: t(17, 7), dur: 240 }
  ];
  const plan = { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
  // 17:18: 9931 (a minute late) left 晴川 at 17:17, a third of the way on to 石泉.
  const now = at(17, 18);
  clock.set(now);
  const here = { lat: sts[1].lat + (sts[2].lat - sts[1].lat) / 3, lon: sts[1].lon + (sts[2].lon - sts[1].lon) / 3, at: now };
  const { st: s } = start(plan, { here });
  await settle();
  assert.deepEqual(show(s), { i: 3, phase: 'on', reached: 3 }, 'on the train, the walk and the bike to it done');
  const p = s.plan;
  assert.equal(String(p.legs[3].train.no), '9931', 'the train you’re really on');
  assert.equal(p.legs[3].dep, at(17, 12));
  assert.equal(String(p.legs[4].train.no), '1760', 'the change at 青嵐: the next train you can catch');
  assert.ok(p.legs.at(-1).arr > now && p.legs.at(-1).arr - now < 60 * 60_000, 'there within the hour, today, not 23 hours on');
  assert.equal(p.legs[0].dep < now, true, 'the steps behind you are today’s too');
  useRail({});
});

test('a block past the stop on a bus that has come (晨光7號 at 青嵐): on board, not still 進站了・招手上車', () => {
  const { plan, st } = busTrip();
  clock.set(plan.legs[1].dep - 30e3);
  const { st: s } = start(plan, { resume: { i: 1, phase: 'before', reached: 1 } });
  for (const x of [0, 10, 40, 75, 110]) {
    clock.add(8e3);
    pos(off(st[1], 0, x));
  }
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
});

test('waiting at the stop, the bus not due for 10 minutes: pacing 60 m up its road is still waiting', () => {
  const { plan, st } = busTrip();
  clock.set(plan.legs[1].dep - 10 * 60e3);
  const { st: s } = start(plan, { resume: { i: 1, phase: 'before', reached: 1 } });
  for (const x of [0, 30, 70, 100]) {
    clock.add(8e3);
    pos(off(st[1], 0, x));
  }
  assert.equal(s.phase, 'before');
});

test('on board the map is the rest of the ride by its stops (not the part behind you, not past your stop); your stop next, close up on it and the YouBike after it', async () => {
  const { stageView } = await import('../public/lib/nav.mjs');
  const { plan, st } = busTrip({ stops: 12, offAt: 8 });
  const ride = { stops: st, i: 1, j: 8, next: 4 };
  const me = off(st[3], 0, 200);
  const pts = stageView(plan, 1, 'on', me, l => l.path, ride);
  const has = s => pts.some(p => p.lat === s.lat && p.lon === s.lon);
  assert.ok(has(st[8]) && has(st[4]), 'to your stop');
  assert.ok(!has(st[2]) && !has(st[10]), 'nothing behind you, nothing past it');
  const near = stageView(plan, 1, 'on', off(st[7], 0, 100), l => l.path, { ...ride, next: 8 });
  const lons = near.map(p => p.lon);
  const span = (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos((st[8].lat * Math.PI) / 180);
  assert.ok(span < 600, `close up at your stop: ${Math.round(span)} m`);
  assert.ok(near.some(p => p.lat === plan.legs[2].to.lat), 'and where you go from it');
});

// A case: started at 雲谷 at 16:13 with 16:12's 9925
// gone by the timetable, so planned on 9931 at 17:12 and 9958 at 17:41 from
// 青嵐; 9925 was 3 minutes late and the rider got on it. On board it's 9925, and
// the change at 青嵐 the one it now makes (9954 at 16:43), there an hour sooner.
test('on an earlier train than planned (9925 running late at 雲谷): the change after it moved sooner, the arrival with it', async () => {
  const { useRail } = await import('../public/lib/nav.mjs');
  const A = { lat: 23.5618, lon: 120.8053 };
  const sts = ['雲谷', '晴川', '石泉', '青嵐', '月港'].map((name, n) => ({ key: `tra:${n}`, sys: 'tra', name, ...off(A, n * 1400, -n * 1400) }));
  const S = n => ({ name: sts[n].name, lat: sts[n].lat, lon: sts[n].lon });
  const run = (no, a, b, t0) => ({ sys: 'tra', no, type: '區間', stops: sts.slice(a, b + 1).map((s, n) => ({ st: s.key, arr: t0 + n * 4 * 60e3 - 30e3, dep: t0 + n * 4 * 60e3 })) });
  const trips = [run('9925', 0, 3, T(16, 12)), run('9931', 0, 3, T(17, 12)), run('9954', 3, 4, T(16, 43)), run('9958', 3, 4, T(17, 41))];
  useRail({ dayTrips: async () => trips, railStations: async () => sts, traLive: async () => new Map([['9925', { delay: 3, st: 'tra:0', status: 2 }]]) });
  const dest = { name: '星城', ...off(sts[4], 300, 0) };
  const path = (a, b) => sts.slice(a, b + 1).map(s => [s.lat, s.lon]);
  const legs = [
    { mode: 'walk', from: { name: 'Home', ...off(A, -300, 0) }, to: S(0), dep: T(17, 5), arr: T(17, 9), dur: 240 },
    { mode: 'tra', name: '區間', short: '區間 9931', train: { no: '9931', type: '區間' }, from: S(0), to: S(3), dep: T(17, 12), arr: T(17, 24) - 30e3, dur: 690, path: path(0, 3) },
    { mode: 'tra', name: '區間', short: '區間 9958', train: { no: '9958', type: '區間' }, from: S(3), to: S(4), dep: T(17, 41), arr: T(17, 45) - 30e3, dur: 210, path: path(3, 4) },
    { mode: 'walk', from: S(4), to: dest, dep: T(17, 45), arr: T(17, 50), dur: 300 }
  ];
  const plan = { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
  clock.set(T(16, 13));
  const { st: s } = start(plan, { here: { ...off(A, -60, 0), at: T(16, 13) } });
  await settle();
  // 9925 leaves at 16:15, a fix every 20 s along the line towards 晴川.
  for (let k = 0; k <= 8; k++) {
    clock.set(T(16, 15) + k * 20_000);
    const f = (k / 8) * 0.6;
    pos({ lat: sts[0].lat + (sts[1].lat - sts[0].lat) * f, lon: sts[0].lon + (sts[1].lon - sts[0].lon) * f });
    await settle();
  }
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
  const p = s.plan;
  assert.equal(String(p.legs[1].train.no), '9925', 'the train you’re really on');
  assert.equal(String(p.legs[2].train.no), '9954', 'the change at 青嵐: the sooner train it now makes');
  assert.equal(p.legs[2].dep, T(16, 43));
  assert.equal(p.arr, T(16, 52), 'there at 16:52, not 17:50');
  useRail({});
});

// Then off at 青嵐 at 16:30 with the trip still waiting for 9958 at 17:41
// (feedback): 9954 at 16:43 is still to come, so that one.
test('waiting at the station with a sooner train still to come: that one, the arrival moved with it', async () => {
  const { useRail } = await import('../public/lib/nav.mjs');
  const A = { lat: 23.5618, lon: 120.8053 };
  const sts = ['青嵐', '月港'].map((name, n) => ({ key: `tra:${n}`, sys: 'tra', name, ...off(A, n * 3000, -n * 3000) }));
  const S = n => ({ name: sts[n].name, lat: sts[n].lat, lon: sts[n].lon });
  const run = (no, t0) => ({ sys: 'tra', no, type: '區間', stops: sts.map((s, n) => ({ st: s.key, arr: t0 + n * 6 * 60e3 - 30e3, dep: t0 + n * 6 * 60e3 })) });
  useRail({ dayTrips: async () => [run('9954', T(16, 43)), run('9958', T(17, 41))], railStations: async () => sts, traLive: async () => new Map() });
  const dest = { name: '星城', ...off(sts[1], 300, 0) };
  const legs = [
    { mode: 'tra', name: '區間', short: '區間 9958', train: { no: '9958', type: '區間' }, from: S(0), to: S(1), dep: T(17, 41), arr: T(17, 47) - 30e3, dur: 330, path: sts.map(s => [s.lat, s.lon]) },
    { mode: 'walk', from: S(1), to: dest, dep: T(17, 47), arr: T(17, 52), dur: 300 }
  ];
  const plan = { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
  clock.set(T(16, 30));
  const { st: s } = start(plan, { here: { ...off(A, 30, 0), at: T(16, 30) } });
  await settle();
  pos(off(A, 25, 5));
  await settle();
  assert.equal(String(s.plan.legs[0].train.no), '9954');
  assert.equal(s.plan.arr, T(16, 54));
  useRail({});
});

// A case: a later train picked on purpose over an
// earlier one, and waiting at 雲谷 the trip said 「區間 9933 次 18:12 開 比較早到，
// 改搭這班」. One picked (a later departure on the plans card, 其他班次, 指定車次)
// is kept: never switched to the sooner one by itself.
test('a later train picked on purpose: kept while waiting, never switched to the sooner one', async () => {
  const { useRail, pickedPlan } = await import('../public/lib/nav.mjs');
  const A = { lat: 23.5618, lon: 120.8053 };
  const sts = ['雲谷', '青嵐'].map((name, n) => ({ key: `tra:${n}`, sys: 'tra', name, ...off(A, n * 3000, -n * 3000) }));
  const S = n => ({ name: sts[n].name, lat: sts[n].lat, lon: sts[n].lon });
  const run = (no, t0) => ({ sys: 'tra', no, type: '區間', stops: sts.map((s, n) => ({ st: s.key, arr: t0 + n * 6 * 60e3 - 30e3, dep: t0 + n * 6 * 60e3 })) });
  useRail({ dayTrips: async () => [run('9933', T(18, 12)), run('9935', T(18, 34))], railStations: async () => sts, traLive: async () => new Map() });
  const dest = { name: '青嵐站前', ...off(sts[1], 300, 0) };
  const trip = (no, t0) => {
    const legs = [
      { mode: 'tra', name: '區間', short: `區間 ${no}`, train: { no, type: '區間' }, from: S(0), to: S(1), dep: t0, arr: t0 + 6 * 60e3 - 30e3, dur: 330, path: sts.map(s => [s.lat, s.lon]) },
      { mode: 'walk', from: S(1), to: dest, dep: t0 + 6 * 60e3, arr: t0 + 11 * 60e3, dur: 300 }
    ];
    return { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
  };
  const early = trip('9933', T(18, 12));
  const later = trip('9935', T(18, 34));
  // Picked over the earlier one: marked; the earlier one itself (nothing sooner beside it): not.
  const plan = pickedPlan(later, [early, later]);
  assert.equal(plan.legs[0].picked, true);
  assert.equal(pickedPlan(early, [early, later]), early);
  clock.set(T(18, 4));
  const { st: s } = start(plan, { here: { ...off(A, 30, 0), at: T(18, 4) } });
  await settle();
  pos(off(A, 25, 5));
  await settle();
  clock.add(2 * 60_000);
  pos(off(A, 20, 5));
  await settle();
  assert.equal(String(s.plan.legs[0].train.no), '9935', 'the train you picked');
  assert.equal(s.plan.arr, later.arr);
  assert.ok(!/比較早到|sooner/.test(s.swap?.text || ''), `no switch said: ${s.swap?.text}`);
  // Not picked (the plan as planned): the sooner one, as before.
  const { st: s2 } = start(trip('9935', T(18, 34)), { here: { ...off(A, 30, 0), at: T(18, 6) } });
  await settle();
  clock.add(2 * 60_000);
  pos(off(A, 25, 5));
  await settle();
  assert.equal(String(s2.plan.legs[0].train.no), '9933');
  useRail({});
});

// A case: opened again at the trip's end (the
// last walk's line a block off), the trip was back on its first walk to the
// YouBike at 臺鐵楓林車站, 2.0 km away.
test('opened again at the end, or where a later walk starts, off its line: that step, not the first', async () => {
  const A = { lat: 23.492, lon: 120.86 };
  const st = { name: '臺鐵楓林車站', ...A };
  const yb = { name: 'YouBike 楓林站', ...off(A, 20, 30) };
  const yb2 = { name: 'YouBike 2', ...off(A, 1200, -1500) };
  const dest = { name: 'Home', ...off(yb2, 50, -250) };
  const line = (a, b) => [[a.lat, a.lon], [b.lat, b.lon]];
  const t0 = T(17, 40);
  const legs = [
    { mode: 'walk', from: st, to: yb, dep: t0, arr: t0 + 60e3, dur: 60, path: line(st, yb) },
    { mode: 'bike', ebike: true, from: yb, to: yb2, rent: yb, dep: t0 + 60e3, arr: t0 + 600e3, dur: 540, path: line(yb, yb2) },
    { mode: 'walk', from: yb2, to: dest, dep: t0 + 600e3, arr: t0 + 900e3, dur: 300, path: line(yb2, off(dest, 0, 120)) }
  ];
  for (const [here, i] of [[off(dest, 80, 0), 2], [off(yb2, 80, 60), 2]]) {
    clock.set(T(17, 15));
    const plan = JSON.parse(JSON.stringify({ legs, dep: t0, arr: legs.at(-1).arr, tags: [], dest }));
    const { st: s } = start(plan, { here: { ...here, at: T(17, 15) }, resume: { i: 0, phase: 'before', reached: 0 } });
    await settle();
    assert.equal(s.i, i);
  }
});

// The same case again: on 9925 after all, found, its stops
// right (青嵐 16:27), but the change at 青嵐 still 9958 at 17:41 and 18:04.
// Two ways it stayed: the planned train's live arrival (9931 at 青嵐) heard
// before the train was found, and still taken as when you're off; and a
// later plan picked from the list (its trains marked picked), the change
// after it kept as picked though the train it was picked for isn't the one
// you're on.
async function earlierTrain({ picked = false, slow = false, ticket = false } = {}) {
  const { useRail } = await import('../public/lib/nav.mjs');
  const A = { lat: 23.5618, lon: 120.8053 };
  const sts = ['雲谷', '晴川', '石泉', '青嵐', '月港'].map((name, n) => ({ key: `tra:${n}`, sys: 'tra', name, ...off(A, n * 1400, -n * 1400) }));
  const S = n => ({ name: sts[n].name, lat: sts[n].lat, lon: sts[n].lon });
  const run = (no, a, b, t0) => ({ sys: 'tra', no, type: '區間', stops: sts.slice(a, b + 1).map((s, n) => ({ st: s.key, arr: t0 + n * 4 * 60e3 - 30e3, dep: t0 + n * 4 * 60e3 })) });
  const trips = [run('9925', 0, 3, T(16, 12)), run('9931', 0, 3, T(17, 12)), run('9954', 3, 4, T(16, 43)), run('9958', 3, 4, T(17, 41))];
  const wait = async n => {
    for (let k = 0; k < n; k++) await new Promise(r => setImmediate(r));
  };
  const board = new Map([['9925', { delay: 1, st: 'tra:0', status: 2 }], ['9931', { delay: 0, st: 'tra:0', status: 0 }]]);
  useRail({
    // (The day's timetable slower to come than the one train's board: as on a phone.)
    dayTrips: async () => (slow && (await wait(8)), trips),
    railStations: async () => sts,
    traLive: async () => board
  });
  const dest = { name: '星城', ...off(sts[4], 300, 0) };
  const path = (a, b) => sts.slice(a, b + 1).map(s => [s.lat, s.lon]);
  const legs = [
    { mode: 'walk', from: { name: 'Home', ...off(A, -300, 0) }, to: S(0), dep: T(17, 5), arr: T(17, 9), dur: 240 },
    { mode: 'tra', name: '區間', short: '區間 9931', train: { no: '9931', type: '區間' }, from: S(0), to: S(3), dep: T(17, 12), arr: T(17, 24) - 30e3, dur: 690, path: path(0, 3), ...(picked ? { picked: true } : {}) },
    { mode: 'tra', name: '區間', short: '區間 9958', train: { no: '9958', type: '區間' }, from: S(3), to: S(4), dep: T(17, 41), arr: T(17, 45) - 30e3, dur: 210, path: path(3, 4), ...(picked ? { picked: true } : {}), ...(ticket ? { picked: true, ticket: true } : {}) },
    { mode: 'walk', from: S(4), to: dest, dep: T(17, 45), arr: T(17, 50), dur: 300 }
  ];
  const plan = { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
  clock.set(T(16, 12));
  const { st: s } = start(plan, { here: { ...off(A, -60, 0), at: T(16, 12) } });
  await settle();
  for (let k = 0; k <= 12; k++) {
    clock.set(T(16, 13) + k * 20_000);
    const f = (k / 12) * 0.7;
    pos({ lat: sts[0].lat + (sts[1].lat - sts[0].lat) * f, lon: sts[0].lon + (sts[1].lon - sts[0].lon) * f });
    await settle();
  }
  useRail({});
  return s;
}
test('on an earlier train than planned, the planned one’s live times heard first: the change after it still moved sooner', async () => {
  const s = await earlierTrain({ slow: true });
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
  assert.equal(String(s.plan.legs[1].train.no), '9925');
  assert.equal(String(s.plan.legs[2].train.no), '9954', 'the change at 青嵐 the train 9925 makes');
  assert.equal(s.plan.arr, T(16, 52));
});
test('on an earlier train than the later plan picked: the change after it moved sooner too', async () => {
  const s = await earlierTrain({ picked: true });
  assert.equal(String(s.plan.legs[1].train.no), '9925');
  assert.equal(String(s.plan.legs[2].train.no), '9954', 'picked for 9931, not for the train you’re on');
  assert.equal(s.plan.arr, T(16, 52));
});
test('on an earlier train, the change after it a train you hold a ticket for: that one kept', async () => {
  const s = await earlierTrain({ ticket: true });
  assert.equal(String(s.plan.legs[1].train.no), '9925');
  assert.equal(String(s.plan.legs[2].train.no), '9958', 'your ticket’s train');
});

// On a bus running late, the app closed and opened again (12-29): the clock had put the ride
// behind you, so the trip opened on the YouBike after it, its 30 minutes running.
test('opened again on a late bus: still on the bus, no YouBike taken, no 下車了 asked off a line only through its stops', async () => {
  const { rental } = await import('./navsim.mjs');
  const L = (name, p) => ({ name, ...p });
  const home = L('示範站', { lat: 23.5, lon: 120.93 });
  const stop = L('示範路口', off(home, 0, 8000));
  const [dockA, dockB, end] = [L('示範公園', off(home, 100, 8000)), L('示範高中', off(home, 100, 9500)), L('示範國中', off(home, 100, 9700))];
  const t0 = T(8);
  const leg = (mode, from, to, a, b, x = {}) => ({ mode, from, to, dep: t0 + a * 60e3, arr: t0 + b * 60e3, dur: (b - a) * 60, ...x });
  const legs = [
    leg('bus', home, stop, 0, 24, { name: '7302', short: '7302', thru: true, path: [[home.lat, home.lon], [stop.lat, stop.lon]] }),
    leg('walk', stop, dockA, 24, 27),
    leg('bike', dockA, dockB, 27, 33),
    leg('walk', dockB, end, 33, 36)
  ];
  clock.set(t0 + 32 * 60e3);
  const kept = { i: 0, reached: 0, phase: 'on', at: t0 + 31 * 60e3 };
  const { st: s } = start({ legs, dep: t0, arr: legs[3].arr, dest: end }, { resume: resumeOf(kept) });
  assert.deepEqual({ i: s.i, phase: s.phase }, { i: 0, phase: 'on' }, 'before any fix');
  s.ride.set(0, { stops: [home, stop], i: 0, j: 1 });
  // Its own road, 450 m off the line between two stops far apart.
  for (let k = 0; k < 30; k++) {
    clock.add(5000);
    pos(off(home, 450, 4000 + k * 50));
    tick(1000);
    await new Promise(r => setImmediate(r));
  }
  assert.deepEqual({ i: s.i, phase: s.phase }, { i: 0, phase: 'on' });
  assert.equal(s.shownTrouble, null);
  assert.equal(rental.rental(), null);
});
