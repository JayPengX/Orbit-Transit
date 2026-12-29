// A bus is never counted down to the second (Jay 12-26: the 1-minute clock
// was often wrong): 即將進站 has no time in it (written as 60 s, one bus had it
// at eight stops at once), so near is said by where its GPS has it, and
// 進站了 only when it's there. Stops and buses made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, start, busTrip, box, off, tick } from './navsim.mjs';
import { busBig, navNotices } from '../public/lib/nav.mjs';
import { busGap, busComing } from '../public/lib/navlive.mjs';
import { etaOf, etaText, busMins } from '../public/lib/bus.mjs';

const text = h => h.replace(/<[^>]+>/g, '');
const row = (EstimateTime, ago = 5, now = Date.now()) => ({ StopUID: 's1', RouteUID: 'R', RouteName: { Zh_tw: 'R' }, Direction: 0, StopStatus: 0, EstimateTime, DataTime: new Date(now - ago * 1000).toISOString() });

test('big: whole minutes, then how far its GPS has it, never m:ss', () => {
  for (let s = -90; s <= 900; s += 7) for (const gap of [null, 320]) assert.doesNotMatch(busBig(s * 1000, { gap }), /\d:\d\d/);
  assert.equal(text(busBig(245_000)), '4分後到站');
  assert.equal(text(busBig(55_000)), '快到了');
  assert.equal(text(busBig(55_000, { gap: 320 })), '300公尺外');
  assert.equal(text(busBig(-80_000, { gap: 1240 })), '1.2公里外', 'still on its way by its GPS: not 可能已過');
  assert.equal(text(busBig(-80_000)), '可能已過');
  assert.match(text(busBig(30_000, { live: false, at: Date.parse('2026-10-19T08:10:00+08:00') })), /08:10時刻表/);
  assert.deepEqual([61, 120, 180, 181, 240, 299].map(busMins), [2, 2, 3, 3, 4, 4]);
});

test('即將進站 (60, no time in it) is never 進站中; 進站中 (0) is', () => {
  const now = Date.now();
  for (const ago of [0, 20, 60]) assert.equal(etaText(etaOf(row(60, ago, now), now), now).main, '即將進站');
  assert.equal(etaText(etaOf(row(0, 10, now), now), now).main, '進站中');
  assert.equal(etaOf(row(0, 10, now), now).here, true);
  assert.equal(etaOf(row(0, 200, now), now).here, false, '進站中 three minutes ago: gone by now');
});

test('here only by its GPS or the city’s 進站中', () => {
  assert.equal(busComing(40), 'due');
  assert.equal(busComing(40, 700), 'due');
  assert.equal(busComing(100, 50), 'here');
  assert.equal(busComing(0, null, true), 'here');
  assert.equal(busComing(100, 700), null);
  assert.equal(busComing(-90), null);
  assert.equal(busComing(600, 20), null, 'one resting at the first stop, off in ten minutes');
});

test('how far the bus is, along its stops; past the stop, or an old fix: not said', () => {
  const { st } = busTrip({ on: 3 });
  const now = Date.now();
  const at = (e, idx, ago = 10) => ({ ...off(st[0], 0, e), idx, at: now - ago * 1000 });
  assert.ok(Math.abs(busGap(at(700, 2), st, 3, now) - 500) < 10);
  assert.equal(busGap(at(1300, 3), st, 3, now), null);
  assert.equal(busGap(at(700, 2, 90), st, 3, now), null);
  assert.equal(busGap(null, st, 3, now), null);
});

test('a bus on a road that goes by the stop and loops back is not at it (12-29: 進站了 with the bus 200 m off)', () => {
  const p = (n, e) => ({ lat: 23.5 + n / 111320, lon: 120.5 + e / 102000 });
  // Up past the stop, 200 m on, then back down to it: along the stops the bus is by the stop, on the map 200 m off.
  const st = [{ uid: 'A', ...p(0, 0) }, { uid: 'B', ...p(500, 200) }, { uid: 'C', ...p(500, 0) }];
  const now = Date.now();
  assert.ok(busGap({ ...p(500, 200), idx: 1, at: now }, st, 2, now) >= 190);
  assert.ok(busGap({ ...p(700, 0), idx: 1, at: now }, st, 2, now) >= 190);
});

test('on the card: 即將進站 with the metres while it comes, 進站了 once it is there', () => {
  const { plan, st, rs } = busTrip({ walk1: 0, on: 3 });
  plan.legs.shift();
  const { st: s } = start(plan);
  s.ride.set(0, { ...rs, i: 3 });
  const put = (e, idx, sec, w = {}) => {
    s.liveAt.set(0, clock.get() + sec * 1000);
    s.where = { k: 3, away: 0, sec, in: sec, far: false, here: false, plate: 'AAA-001', ...w };
    s.bus = { ...off(st[0], 0, e), plate: 'AAA-001', idx, at: clock.get() };
    s.drawn = 0;
    tick(1000);
    return text(box.querySelector('.ot-nav-topw').innerHTML);
  };
  const off600 = put(600, 1, 60);
  assert.match(off600, /搭 [^]*7302[^]*600公尺外/, 'the city says 即將進站 with it 600 m away: the metres, no 即將進站 yet');
  const near = put(800, 2, 60);
  assert.match(near, /7302 即將進站/);
  assert.match(near, /400公尺外/);
  assert.doesNotMatch(near, /進站了|\d:\d\d ?後到站/);
  const here = put(1170, 3, 60);
  assert.match(here, /7302 進站了/);
  assert.doesNotMatch(here, /公尺外/);
});

test('按下車鈴 on the lock screen: checked against your own bus there, never a time set ahead', () => {
  const { plan, st } = busTrip({ on: 1, offAt: 5 });
  const now = plan.legs[1].dep;
  const info = new Map([[1, { leg: { ...plan.legs[1], route: { uid: 'HSZ0058', dir: 0 } }, way: { w: { dir: 0, stops: st.map(s => ({ ...s, uid: `HSZ${s.uid}` })) }, i: 1 } }]]);
  const by = now + 7 * 60_000;
  const n = navNotices(plan, 1, info, now, new Map([[1, by]]), 'AAA-001').find(x => x.tag === 'nav:off:1');
  assert.deepEqual(n.check, { off: { city: 'Hsinchu', route: 'HSZ0058', dir: 0, stop: 'HSZs5', before: ['HSZs1', 'HSZs2', 'HSZs3', 'HSZs4'], by, plate: 'AAA-001' } });
  assert.equal(n.at, by - 5 * 60_000, 'looked for early: a quick bus');
  // Late past the time set: still checked, and known by the same end (told once).
  const later = navNotices(plan, 1, info, by + 4 * 60_000, new Map([[1, by]])).find(x => x.tag === 'nav:off:1');
  assert.equal(later.until, n.until);
});
