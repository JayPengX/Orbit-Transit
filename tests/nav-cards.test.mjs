// Navigation's two cards (Jay 12-30): each thing said once and tight ("a bit too many space"), and
// a walk's metres and minutes both from its road (15′ on the chip, 還要 12 分 above it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comingText, navTimes, paceOf, wayLeft } from '../public/lib/nav.mjs';

const nav = readFileSync(new URL('../public/lib/nav.mjs', import.meta.url), 'utf8');
const now = Date.UTC(2026, 11, 30, 8, 0);
const stops = ['示範一', '示範二', '示範三', '示範四'].map((name, i) => ({ name, lat: 23.46 + i * 0.004, lon: 120.89 }));

test('waiting for a bus: its time alone, then where it is; never that it is coming twice', () => {
  const l = { mode: 'bus', name: '示範1路', short: '示範1路', from: stops[3], to: { name: '示範公園', lat: 23.5, lon: 120.89 }, dep: now + 40_000, arr: now + 600_000 };
  const plan = { legs: [l], dep: l.dep, arr: l.arr };
  const live = new Map([[0, l.dep]]);
  const times = navTimes(plan, 0, 'before', null, live, now);
  assert.equal(paceOf(plan, 0, 'before', times, live, now, '即時', true).text, '16:00 到站・即時');
  const rs = { i: 3, stops };
  assert.equal(comingText(rs, { k: 3, away: 0, in: 40 }, l), '剛過 示範三・下一站就是這裡');
  assert.equal(comingText(rs, { k: 1, away: 2, in: 30 }, l), '還有 2 站・快到 示範二');
  assert.equal(comingText(rs, { k: 0, away: 3, in: 90, far: true }, l), '還有 3 站');
});

test("a walk's time left is by its road once it's known, as its metres are", () => {
  // (A road twice the straight line: up, across and back down; 111 m to 0.001°.)
  const enc = pts => {
    let out = '';
    let la = 0;
    let lo = 0;
    const one = v => {
      let n = v < 0 ? ~(v << 1) : v << 1;
      while (n >= 32) (out += String.fromCharCode((32 | (n & 31)) + 63)), (n >>= 5);
      out += String.fromCharCode(n + 63);
    };
    for (const [a, b] of pts) one(Math.round(a * 1e5) - la), one(Math.round(b * 1e5) - lo), (la = Math.round(a * 1e5)), (lo = Math.round(b * 1e5));
    return out;
  };
  const from = { lat: 23.46, lon: 120.89 };
  const to = { name: '示範公園', lat: 23.46, lon: 120.895 };
  const walk = { mode: 'walk', from, to, dur: 480, dist: 660, dep: now, arr: now + 480_000 };
  const plan = { legs: [walk], dep: now, arr: walk.arr };
  const guess = navTimes(plan, 0, 'before', from, new Map(), now).eta;
  walk.poly = enc([[23.46, 120.89], [23.463, 120.89], [23.463, 120.895], [23.46, 120.895]]);
  walk.fmt = '';
  const left = wayLeft(walk, from);
  assert.ok(left > 1100 && left < 1250, `${left} m`);
  const eta = navTimes(plan, 0, 'before', from, new Map(), now).eta;
  assert.ok(eta - guess > 4 * 60_000, 'the longer road takes longer');
  assert.ok(Math.abs((eta - now) / 60_000 - left / 83) < 0.1);
});

test("the steps' chip counts what's left; on the last step the row is put away", () => {
  assert.match(nav, /chipText\(x, state\.liveAt\.get\(k\), k === at/);
  assert.match(nav, /row\.hidden = state\.reached >= last/);
});
