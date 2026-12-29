// 換條分支 (feedback): under way, the trip's other ways that share the part
// behind you are offered and taken; one that parted behind you never is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { branchOf, branchesOf, keepBranches } from '../public/lib/branch.mjs';

const T = Date.parse('2026-11-26T17:00:00+08:00');
const m = k => T + k * 60_000;
const P = {
  here: { name: '月港高中', lat: 23.5044, lon: 120.9211 },
  hc: { name: '月港', lat: 23.4984, lon: 120.9283 },
  zz: { name: '青嵐', lat: 23.5193, lon: 120.8690 },
  lj: { name: '楓林', lat: 23.4925, lon: 120.8598 },
  stop: { name: '示範體育場', lat: 23.4820, lon: 120.8730 },
  end: { name: '示範體育場', lat: 23.4820, lon: 120.8730 }
};
const walk = (from, to, a, b) => ({ mode: 'walk', from, to, dep: m(a), arr: m(b) });
const train = (to, b) => ({ mode: 'tra', name: '區間', train: { no: '1231' }, from: P.hc, to, dep: m(10), arr: m(b) });
const viaZz = { dep: m(0), arr: m(40), legs: [walk(P.here, P.hc, 0, 8), train(P.zz, 22), { mode: 'bike', from: P.zz, to: P.end, dep: m(24), arr: m(40) }] };
const viaLj = { dep: m(0), arr: m(38), legs: [walk(P.here, P.hc, 0, 8), train(P.lj, 25), { mode: 'bus', name: '1', from: P.lj, to: P.stop, dep: m(30), arr: m(36) }, walk(P.stop, P.end, 36, 38)] };
const byBus = { dep: m(0), arr: m(45), legs: [walk(P.here, P.stop, 0, 45)] };

test('on the same train: the other station to get off at is a branch, till the train is past it', () => {
  const b = branchOf(viaZz, 1, viaLj, m(15));
  assert.equal(b.kind, 'off');
  assert.equal(b.n, 1);
  assert.equal(b.at, '楓林');
  // (Its train already at 楓林: too late.)
  assert.equal(branchOf(viaZz, 1, viaLj, m(25)), null);
});

test('a way that parted behind you (another start) is never a branch', () => {
  assert.equal(branchOf(viaZz, 1, byBus, m(15)), null);
  assert.deepEqual(keepBranches(viaZz, [viaZz, viaLj, byBus]).map(x => x.arr), [m(38)]);
});

test('kept with the plan, listed soonest first; the same way never', () => {
  const p = { ...viaZz, branches: keepBranches(viaZz, [viaZz, viaLj, byBus]) };
  const list = branchesOf(p, 0, m(5));
  assert.equal(list.length, 1);
  assert.equal(list[0].arr, m(38));
  assert.equal(branchesOf({ ...viaZz, branches: [{ legs: viaZz.legs, arr: viaZz.arr }] }, 0, m(5)).length, 0);
});

// feedback: "I don't wanna ride bike, I want to walk to the stop": a YouBike ahead walked
// instead is a branch of its own, while the walk still catches the ride after it.
test('a YouBike to the stop, walked instead, is offered while it still catches the bus', async () => {
  const { onFoot, branchWay } = await import('../public/lib/branch.mjs');
  const park = { name: '示範公園', lat: 25.0330, lon: 121.5430 };
  const dockA = { name: 'YouBike 公園站', lat: 25.0332, lon: 121.5432 };
  const dockB = { name: 'YouBike 站前', lat: 25.0378, lon: 121.5430 };
  const stop = { name: '捷運站', lat: 25.0380, lon: 121.5430 };
  const far = { name: '終點', lat: 25.0600, lon: 121.5600 };
  const bus = (dep, no = '7302') => ({ mode: 'bus', name: no, short: no, from: stop, to: far, dep: m(dep), arr: m(dep + 20) });
  const first = { mode: 'bus', name: '綠41', short: '綠41', from: P.here, to: park, dep: m(0), arr: m(10) };
  const byBike = busAt => ({ dep: m(0), arr: m(busAt + 20), legs: [first, walk(park, dockA, 10, 11), { mode: 'bike', from: dockA, to: dockB, dep: m(12), arr: m(14) }, walk(dockB, stop, 14, 15), bus(busAt)] });
  // About 560 m: 9 minutes on foot, the bus at 10:22 caught, at 10:16 not.
  const foot = onFoot(byBike(22), 1);
  assert.deepEqual(foot.legs.map(l => l.mode), ['bus', 'walk', 'bus']);
  assert.equal(foot.legs[1].from.name, '示範公園');
  assert.equal(foot.legs[1].to.name, '捷運站');
  assert.equal(foot.arr, m(42), 'the same bus: there at the same time');
  assert.equal(onFoot(byBike(16), 1), null, 'too slow on foot for that bus');
  // Offered under way, on the bus before it.
  const list = branchesOf({ ...byBike(22), branches: [] }, 0, m(5));
  assert.equal(list.length, 1);
  assert.equal(list[0].at, '示範公園');
  assert.equal(branchWay(list[0]), '走路 → 7302');
  // (With you on that bus, kilometres off yet: the walk is from its stop, not from the bus.)
  assert.equal(branchesOf({ ...byBike(22), branches: [] }, 0, m(5), { pos: { lat: 25.1, lon: 121.6 }, phase: 'on' }).length, 1);
  // The ways said short: the same train twice in a row once, with its change.
  const tra = to => ({ mode: 'tra', name: '區間', from: P.hc, to, dep: m(30), arr: m(40) });
  assert.equal(branchWay({ kind: 'after', n: 0, legs: [{ mode: 'bike', from: park, to: dockB }, tra(P.zz), tra(P.lj), { mode: 'bike', from: P.lj, to: P.end }] }), 'YouBike → 台鐵（換車） → YouBike');
});

// feedback: "you don't have to force someone to walk to the YouBike station when they are walking
// to the stop": on the walk to the dock, walking instead is from you, now, straight to the stop.
test('on the walk to the dock, walking instead goes from where you are to the stop, not by the dock', async () => {
  const { onFoot, branchWay } = await import('../public/lib/branch.mjs');
  const park = { name: '示範公園', lat: 25.0330, lon: 121.5430 };
  const dockA = { name: 'YouBike 公園站', lat: 25.0322, lon: 121.5422 };
  const dockB = { name: 'YouBike 站前', lat: 25.0378, lon: 121.5430 };
  const stop = { name: '捷運站', lat: 25.0380, lon: 121.5430 };
  const far = { name: '終點', lat: 25.0600, lon: 121.5600 };
  const plan = { dep: m(0), arr: m(42), branches: [], legs: [{ mode: 'bus', name: '綠41', short: '綠41', from: P.here, to: park, dep: m(0), arr: m(10) }, walk(park, dockA, 10, 12), { mode: 'bike', from: dockA, to: dockB, dep: m(13), arr: m(15) }, walk(dockB, stop, 15, 16), { mode: 'bus', name: '7302', short: '7302', from: stop, to: far, dep: m(22), arr: m(42) }] };
  // Off the bus, a minute up the road toward the stop.
  const pos = { lat: 25.0340, lon: 121.5430 };
  const [b] = branchesOf(plan, 1, m(11), { pos, phase: 'before' });
  assert.equal(b.kind, 'here');
  assert.equal(b.n, 1);
  assert.deepEqual(b.legs.map(l => l.mode), ['bus', 'walk', 'bus']);
  assert.deepEqual([b.legs[1].from.lat, b.legs[1].to.name], [pos.lat, '捷運站'], 'from you to the stop, no dock');
  assert.equal(b.legs[1].dep, m(11), 'from now');
  assert.equal(branchWay(b), '走路 → 7302');
  // On the bike, riding: no walking instead.
  assert.equal(branchesOf(plan, 2, m(14), { pos, phase: 'on' }).length, 0);
  // Too far to make the bus on foot from where you are: not offered.
  assert.equal(onFoot(plan, 1, { pos: { lat: 25.0200, lon: 121.5430 }, now: m(11) }), null);
});
