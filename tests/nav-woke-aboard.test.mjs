// A reported case, 08:14 on 普悠瑪 107 月港 → 彰化, past 港南 by the coast: the
// trip card said 「搭 台鐵 自強 105 次・月港 08:23 開」, the bottom 09:52 晚 19 分,
// and the line was drawn straight 月港 → 彰化, km off the rider's dot. The phone,
// back from sleep, handed over its last fix (at 月港 station) as if new: the
// trip took the rider for still there after 107 left, 沒趕上, and moved them to 105
// (dropping 107's line); 105's walk after it was moved by when it leaves, not
// when it gets in. Replayed here on a made-up map (月港 to 南灣 by the coast are
// not real places) with a stand-in timetable; 苗栗, 臺中 and 彰化 are the real stations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pos, tick, start, show, box } from './navsim.mjs';
const nav = await import('../public/lib/nav.mjs');

const settle = async () => {
  for (let n = 0; n < 50; n++) await new Promise(r => setImmediate(r));
};
const D = s => Date.parse(`2026-11-07T${s}:00+08:00`);
// Stations and a day's timetable, shaped like TDX's Station and DailyTrainTimetable.
const ST = { 1210: ['月港', 23.49843, 120.92843], 1220: ['柳橋', 23.51269, 120.97156], 1230: ['港南', 23.53689, 120.98612], 1240: ['雲崖', 23.57709, 121.02817], 1250: ['南灣', 23.61346, 121.01959], 3160: ['苗栗', 24.57001, 120.82233], 3300: ['臺中', 24.13728, 120.68691], 3360: ['彰化', 24.08177, 120.53854] };
const sts = Object.entries(ST).map(([id, [name, lat, lon]]) => ({ key: `tra:${id}`, sys: 'tra', name, lat, lon }));
const S = id => ({ name: ST[id][0], lat: ST[id][1], lon: ST[id][2] });
const run = (no, type, stops) => ({ sys: 'tra', no, type, stops: stops.map(([id, a, d]) => ({ st: `tra:${id}`, arr: D(a), dep: D(d ?? a) })) });
const trips = [
  run('107', '普悠瑪', [[1210, '08:05', '08:07'], [3300, '08:54', '08:56'], [3360, '09:08', '09:10']]),
  run('105', '自強', [[1210, '08:20', '08:22'], [1250, '08:36', '08:38'], [3160, '08:48', '08:49'], [3300, '09:25', '09:27'], [3360, '09:41', '09:43']]),
  run('1117', '區間', [[1210, '07:58', '08:00'], [1220, '08:05'], [1230, '08:09', '08:15'], [1240, '08:21'], [1250, '08:26', '08:27'], [3160, '08:42']])
];
// TrainLiveBoard at 08:15: 107 just past 港南 on time, 105 at a station north of 月港 (not listed), 1 late.
const live = new Map([['107', { delay: 0, st: 'tra:1230', status: 2 }], ['105', { delay: 1, st: 'tra:1170', status: 2 }]]);
const line = [1210, 1220, 1230, 1240, 1250, 3160, 3300, 3360].map(id => [ST[id][1], ST[id][2]]);
const dest = { name: '彰化', lat: 24.079, lon: 120.545 };
function trip() {
  nav.useRail({ dayTrips: async () => trips, railStations: async () => sts, traLive: async () => live });
  const legs = [
    { mode: 'walk', from: { name: 'Home', lat: 23.496, lon: 120.924 }, to: S(1210), dep: D('07:55'), arr: D('08:01'), dur: 360 },
    { mode: 'tra', name: '普悠瑪', short: '普悠瑪 107', train: { no: '107', type: '普悠瑪' }, from: S(1210), to: S(3360), dep: D('08:07'), arr: D('09:08'), dur: 3660, path: line },
    { mode: 'walk', from: S(3360), to: dest, dep: D('09:08'), arr: D('09:18'), dur: 600 }
  ];
  return { legs, dep: legs[0].dep, arr: legs.at(-1).arr, tags: [], dest };
}
// 107 by the coast: 月港 08:07, 柳橋 08:10, 港南 08:12:50, 雲崖 08:15:30, 南灣 08:18.
const way = [[D('08:07'), 1210], [D('08:10'), 1220], [D('08:12') + 50e3, 1230], [D('08:15') + 30e3, 1240], [D('08:18'), 1250]];
const where = t => {
  for (let x = 0; x < way.length - 1; x++) {
    const [t0, a] = way[x];
    const [t1, b] = way[x + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return { lat: ST[a][1] + (ST[b][1] - ST[a][1]) * f, lon: ST[a][2] + (ST[b][2] - ST[a][2]) * f };
    }
  }
};
const topText = () => box.querySelector('.ot-nav-topw').innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
// At 月港 station from 08:01 to 08:06:40, a fix every 20 s.
async function atStation() {
  clock.set(D('08:01'));
  const r = start(trip(), { resume: { i: 1, phase: 'before', reached: 1 } });
  for (let t = D('08:01'); t < D('08:07'); t += 20_000) {
    clock.set(t);
    pos({ lat: ST[1210][1], lon: ST[1210][2] });
    tick(1000);
    await settle();
  }
  assert.deepEqual(show(r.st), { i: 1, phase: 'before', reached: 1 });
  return r;
}
// Asleep from 08:07 to `wake` (no fix, no timer); back, then a fix every 5 s along the coast.
async function ride(s, wake, until, first = null) {
  clock.set(wake);
  if (first) {
    first();
    tick(1000);
    await settle();
  }
  for (let t = wake; t <= until; t += 5000) {
    clock.set(t);
    pos(where(t), 15);
    tick(1000);
    await settle();
  }
}

test('back from sleep on 107 past 港南, the phone’s old fix at 月港 handed over first: never 沒趕上, on 107, there 09:18', async () => {
  const { st: s } = await atStation();
  await ride(s, D('08:14'), D('08:15'), () => pos({ lat: ST[1210][1], lon: ST[1210][2] }, 30, D('08:06') + 40e3));
  assert.equal(String(s.plan.legs[1].train.no), '107', 'the train being ridden');
  assert.ok(!/沒趕上|Missed/.test(s.swap?.text || ''), `no miss said: ${s.swap?.text}`);
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
  assert.equal(s.plan.arr, D('09:18'));
  s.render();
  assert.match(topText(), /坐到 彰化 下車/);
  assert.doesNotMatch(topText(), /搭 台鐵 自強 105/);
});

test('its last good fix 250 m out as 107 pulled away, then nothing: not taken as missed, on it once fixes come', async () => {
  const { st: s } = await atStation();
  clock.set(D('08:07') + 50e3);
  pos(where(D('08:07') + 10e3), 20);
  await settle();
  // (Silent in the train till 08:10, the live board read meanwhile: at 08:09:40, past 107's time and 2½ minutes.)
  for (let t = D('08:07') + 55e3; t < D('08:10'); t += 5000) {
    clock.set(t);
    tick(1000);
    if (t === D('08:09') + 40e3) s.go(s.i, s.phase);
    await settle();
  }
  assert.equal(String(s.plan.legs[1].train.no), '107');
  await ride(s, D('08:10'), D('08:11'));
  assert.equal(String(s.plan.legs[1].train.no), '107');
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
});

test('the old fix taken as new (no stamp to tell): 105 for a moment, then on 107 again within a minute of the coast, there 09:18', async () => {
  const { st: s } = await atStation();
  await ride(s, D('08:14'), D('08:15'), () => pos({ lat: ST[1210][1], lon: ST[1210][2] }, 30));
  assert.equal(String(s.plan.legs[1].train.no), '107', 'the train being ridden, found from where the phone is');
  assert.deepEqual(show(s), { i: 1, phase: 'on', reached: 1 });
  assert.equal(s.plan.arr, D('09:18'));
  assert.ok(!/沒趕上|Missed/.test(s.swap?.text || ''), `the miss taken back: ${s.swap?.text}`);
});

test('another train taken: what follows moves by when it gets in (105 for 107: the walk 09:41 → 09:51, not 09:33), its line found again', () => {
  const plan = trip();
  nav.retimeRide(plan, 1, { dep: D('08:22'), arr: D('09:41'), train: { sys: 'tra', no: '105', type: '自強' } });
  assert.equal(plan.legs[2].dep, D('09:41'));
  assert.equal(plan.arr, D('09:51'));
  plan.legs[1].track = 2;
  nav.retimeRide(plan, 1, { dep: D('08:07'), arr: D('09:08'), train: { sys: 'tra', no: '107', type: '普悠瑪' } });
  assert.equal(plan.arr, D('09:18'));
  assert.ok(!plan.legs[1].path && !plan.legs[1].track, 'its line to be found again (tab-map navDraw), never the old train’s nor a straight one');
  nav.useRail({});
});

// Then (08:43, past 三義) the trip started again from the pinned trip: its
// 107 rolled to tomorrow's, the card counting down to it (1419 分 here), and the
// ride drawn straight 苗栗 → 臺中 (TDX's track can't be followed on the 山線) far
// off the rider. Now the ride is OpenStreetMap's track (public/rail-tra.json) and
// the rider is found on today's 107 from where the phone is. This part runs on
// the real 山線 south of 苗栗 (real public stations), boarding at 苗栗.
const { readFileSync } = await import('node:fs');
const { railGroups, railWayIn } = await import('../public/lib/shapes.mjs');
const osm = JSON.parse(readFileSync(new URL('../public/rail-tra.json', import.meta.url), 'utf8'));
const groups = railGroups({ lines: [], osm }, 'tra');
const P = id => [ST[id][1], ST[id][2]];
const M = (a, b) => Math.hypot((a[0] - b[0]) * 111_000, (a[1] - b[1]) * 101_000);
// (To the line between its points, not only its points: a straight stretch has few.)
const nearLine = (w, p) => {
  let best = Infinity;
  for (let k = 1; k < w.length; k++) {
    const [ax, ay, bx, by, px, py] = [w[k - 1][1] * 101_000, w[k - 1][0] * 111_000, w[k][1] * 101_000, w[k][0] * 111_000, p[1] * 101_000, p[0] * 111_000];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
};
// Stations on the way (public 台鐵 stations).
const SAN = { 銅鑼: [24.487, 120.786], 三義: [24.42066, 120.77393], 泰安: [24.33146, 120.74181], 豐原: [24.2542, 120.7234] };
// 107 calling at 苗栗 for this part: 苗栗 08:22, 臺中 08:54, 彰化 09:08.
const trips107 = trips.map(t => (t.no === '107' ? run('107', '普悠瑪', [[1210, '08:05', '08:07'], [3160, '08:21', '08:22'], [3300, '08:54', '08:56'], [3360, '09:08', '09:10']]) : t));

test('the 山線 drawn along the track: 苗栗 → 臺中 by 銅鑼, 三義, 泰安 and 豐原, about 53 km (50 straight), never straight', () => {
  const w = railWayIn(groups, P(3160), P(3300));
  assert.ok(w?.length > 50, 'a way along the track');
  const km = w.reduce((s, p, k) => (k ? s + M(w[k - 1], p) : s), 0) / 1000;
  assert.ok(km > 51 && km < 60, `${km} km`);
  for (const [name, p] of Object.entries(SAN)) assert.ok(nearLine(w, p) < 600, `${name}: ${Math.round(nearLine(w, p))} m off`);
});

test('started again at 08:42 past 三義 on a plan timed for tomorrow’s 107: on today’s 107, no 搭錯車, there 09:18 today', async () => {
  const line = [P(3160), P(3300), P(3360)].reduce((w, p, k, all) => (k ? [...w, ...railWayIn(groups, all[k - 1], p).slice(1)] : [p]), []);
  const DAY = 86_400_000;
  const plan = trip();
  nav.useRail({ dayTrips: async () => trips107, railStations: async () => sts, traLive: async () => live });
  plan.legs = plan.legs.slice(1);
  Object.assign(plan.legs[0], { from: S(3160), dep: D('08:22'), dur: 46 * 60 });
  for (const l of plan.legs) (l.dep += DAY), (l.arr += DAY);
  plan.legs[0].path = line;
  Object.assign(plan, { dep: plan.legs[0].dep, arr: plan.legs.at(-1).arr });
  // 107 along the track by the clock: 苗栗 08:22, 臺中 08:54.
  const toTc = railWayIn(groups, P(3160), P(3300));
  const cum = toTc.map((p, k) => (k ? toTc.slice(0, k + 1).reduce((s, q, n) => (n ? s + M(toTc[n - 1], q) : s), 0) : 0));
  const on = t => {
    const want = ((t - D('08:22')) / (32 * 60e3)) * cum.at(-1);
    const k = Math.max(1, cum.findIndex(c => c >= want));
    const f = (want - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
    return { lat: toTc[k - 1][0] + (toTc[k][0] - toTc[k - 1][0]) * f, lon: toTc[k - 1][1] + (toTc[k][1] - toTc[k - 1][1]) * f };
  };
  clock.set(D('08:42'));
  const { st: s } = start(plan, { here: { ...on(D('08:42')), at: D('08:42') } });
  await settle();
  for (let t = D('08:42'); t <= D('08:45'); t += 5000) {
    clock.set(t);
    pos(on(t), 20);
    tick(1000);
    await settle();
  }
  assert.deepEqual(show(s), { i: 0, phase: 'on', reached: 0 });
  assert.equal(s.plan.legs[0].dep, D('08:22'), 'today’s');
  assert.equal(s.plan.arr, D('09:18'));
  s.render();
  assert.match(topText(), /坐到 彰化 下車/);
  assert.doesNotMatch(topText(), /搭錯車|1419/);
  nav.useRail({});
});
