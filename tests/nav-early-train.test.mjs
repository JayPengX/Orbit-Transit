// feedback: navigating to 雲谷 for 區間 9931 at 17:12 (on to
// 白鷺), the rider took 9925 an hour sooner, which ends at 青嵐. Riding it out of
// 雲谷, the trip kept them on the walk to 雲谷, its road redrawn from wherever
// the train had got to: 9925 doesn't reach 白鷺, so it was never taken for
// the train being ridden. Replayed here on a made-up afternoon's timetable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pos, tick, start, show, off } from './navsim.mjs';
const nav = await import('../public/lib/nav.mjs');

const settle = async () => {
  for (let n = 0; n < 50; n++) await new Promise(r => setImmediate(r));
};
const D = s => Date.parse(`2026-11-20T${s}:00+08:00`);
const ST = { 1250: ['雲谷', 23.5621, 120.8073], 1249: ['石泉', 23.54, 120.841], 1194: ['青嵐', 23.5187, 120.8678], 1193: ['新莊', 23.5117, 120.8784], 1192: ['白鷺', 23.5049, 120.8939] };
const sts = Object.entries(ST).map(([id, [name, lat, lon]]) => ({ key: `tra:${id}`, sys: 'tra', name, lat, lon }));
const S = id => ({ name: ST[id][0], lat: ST[id][1], lon: ST[id][2] });
const run = (no, ids, times) => ({ sys: 'tra', no, type: '區間', stops: ids.map((id, k) => ({ st: `tra:${id}`, arr: D(times[k]), dep: D(times[k]) })) });
const trips = [
  run('9925', [1250, 1249, 1194], ['16:12', '16:22', '16:28']),
  run('9931', [1250, 1249, 1194, 1193, 1192], ['17:12', '17:22', '17:27', '17:30', '17:34']),
  run('9956', [1194, 1193, 1192], ['16:43', '16:46', '16:50'])
];
const line = [1250, 1249, 1194, 1193, 1192].map(id => [ST[id][1], ST[id][2]]);
const home = { name: 'Home', ...off(S(1250), -300, 300) };
const dest = { name: 'Dest', ...off(S(1192), 300, 0) };
function trip() {
  nav.useRail({ dayTrips: async () => trips, railStations: async () => sts, traLive: async () => new Map() });
  const legs = [
    { mode: 'walk', from: home, to: S(1250), dep: D('17:02'), arr: D('17:08'), dur: 360 },
    { mode: 'tra', name: '區間', short: '區間 9931', train: { no: '9931', type: '區間' }, from: S(1250), to: S(1192), dep: D('17:12'), arr: D('17:34'), dur: 1320, path: line },
    { mode: 'walk', from: S(1192), to: dest, dep: D('17:34'), arr: D('17:38'), dur: 240 }
  ];
  return { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
}
// Where 9925 is, by its clock.
const onTrain = t => {
  const seg = t < D('16:22') ? [1250, 1249, D('16:12'), D('16:22')] : [1249, 1194, D('16:22'), D('16:28')];
  const f = Math.max(0, Math.min(1, (t - seg[2]) / (seg[3] - seg[2])));
  const [a, b] = [ST[seg[0]], ST[seg[1]]];
  return { lat: a[1] + (b[1] - a[1]) * f, lon: a[2] + (b[2] - a[2]) * f };
};

async function ride({ every = 10_000, acc = 20, walked = true } = {}) {
  clock.set(D('16:00'));
  pos(home, 10);
  const r = start(trip(), { resume: { i: 0, phase: 'before', reached: 0 } });
  await settle();
  for (let t = D('16:00'); t <= D('16:20'); t += every) {
    clock.set(t);
    const w = Math.min(1, (t - D('16:00')) / 600_000);
    const p = t < D('16:10') ? { lat: home.lat + (ST[1250][1] - home.lat) * w, lon: home.lon + (ST[1250][2] - home.lon) * w } : t < D('16:12') ? S(1250) : onTrain(t);
    if (walked || t >= D('16:12')) pos(p, t >= D('16:12') ? acc : 10);
    tick(1000);
    await settle();
  }
  return r;
}
const check = r => {
  assert.deepEqual(show(r.st), { i: 1, phase: 'on', reached: 1 }, 'on the train, not the walk');
  const legs = nav.savedNav()?.plan?.legs;
  assert.equal(String(legs[1].train.no), '9925', 'the train you are on');
  assert.equal(legs[1].to.name, '青嵐', 'to where it ends');
  assert.equal(String(legs[2].train.no), '9956', 'then the sooner train on from 青嵐, not 9931 at 17:27');
  assert.equal(legs[2].to.name, '白鷺');
  assert.equal(legs.at(-1).arr, D('16:54'), 'there at 16:54, not 17:38');
};

test('on a train an hour sooner that ends short of your stop (9925 to 青嵐 for 9931 to 白鷺): on it, a change at 青嵐, never the walk redrawn after you', async () => {
  check(await ride());
});
test('the same with rough fixes from inside the train', async () => {
  check(await ride({ every: 20_000, acc: 200 }));
});
test('the same with no fixes on the walk (the phone asleep till on the train)', async () => {
  check(await ride({ walked: false }));
});
test('trainNow: a train that ends short of your stop on the planned train’s way is the one, cut where it ends; one off the way is not', () => {
  const leg = { mode: 'tra', from: S(1250), to: S(1192), dep: D('17:12'), train: { no: '9931' } };
  const t = nav.trainNow(trips, sts, leg, onTrain(D('16:15')), new Map(), D('16:15'), 2500, { cut: true });
  // (Not asked for one: none.)
  assert.equal(nav.trainNow(trips, sts, leg, onTrain(D('16:15')), new Map(), D('16:15')), null);
  assert.equal(t?.train.no, '9925');
  assert.equal(t.end.name, '青嵐');
  assert.deepEqual([t.rest.dep, t.rest.arr, t.rest.train.no], [D('17:27'), D('17:34'), '9931']);
  // (No train planned to meet it again: none.)
  assert.equal(nav.trainNow(trips, sts, { ...leg, train: { no: '9999' } }, onTrain(D('16:15')), new Map(), D('16:15'), 2500, { cut: true }), null);
});

test('on board, the dot on the ride’s line where weak GPS puts you beside it; off it far, or not on board, where the fix says', () => {
  const plan = trip();
  const ride = plan.legs[1];
  // 400 m north-east of the track between 雲谷 and 石泉 (feedback, 9925 across the fields).
  const mid = { lat: (ST[1250][1] + ST[1249][1]) / 2, lon: (ST[1250][2] + ST[1249][2]) / 2 };
  const fix = { ...off(mid, 280, 280), acc: 300 };
  const s = nav.onRideLine(plan, 1, 'on', fix);
  assert.ok(s.snapped);
  const k = ride.path.map(([lat, lon]) => ({ lat, lon }));
  // (On the straight between the two stations: its cross product with them ~0.)
  const cross = (k[1].lat - k[0].lat) * (s.lon - k[0].lon) - (k[1].lon - k[0].lon) * (s.lat - k[0].lat);
  assert.ok(Math.abs(cross) < 1e-9, 'on the line');
  assert.equal(nav.onRideLine(plan, 1, 'before', fix), fix, 'not on board yet: where it says');
  assert.equal(nav.onRideLine(plan, 0, 'before', fix), fix, 'walking: where it says');
  const far = { ...off(mid, 3000, 3000), acc: 30 };
  assert.equal(nav.onRideLine(plan, 1, 'on', far), far, '4 km off: where it says');
});

test('the rest planned for you from a stop: plain YouBike unless 偏好電輔車 asks for e-bikes, even when the e-bike way is 推薦', async () => {
  const { ownPick } = await import('../public/lib/plan.mjs');
  const ride = ebike => ({ mode: 'bike', ...(ebike ? { ebike: true } : {}) });
  const e = { top: true, legs: [{ mode: 'walk' }, ride(true)] };
  const plain = { legs: [{ mode: 'walk' }, ride(false)] };
  assert.equal(ownPick([e, plain], false), plain);
  assert.equal(ownPick([e, plain], true), e);
  // (Only an e-bike way at all: that one, rather than nothing.)
  assert.equal(ownPick([e], false), e);
});
