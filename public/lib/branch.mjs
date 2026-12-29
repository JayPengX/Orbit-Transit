// 換條分支 (feedback): the trip's other ways that share the part behind
// you, and part ahead you're not yet on, switched to while under way: the same
// train with another station to get off at (青嵐 and a YouBike, or 楓林 and a
// bus), or the same start with another way after a change. Kept with the
// navigated plan (`branches`, from the plans it was picked from); pure, so
// nav.mjs applies one (navBranch) and tab-map lists them.
import { isRide, meters, walkSec } from './util.mjs';
import { W } from '#kit/lang.mjs';

const close = (a, b, m) => a?.lat != null && b?.lat != null && meters(a.lat, a.lon, b.lat, b.lon) < m;
// The same run of a bus or train: boarded at the same stop at the same time
// (a train by its number when both know it, a bus by its name).
export const sameRun = (a, b) =>
  isRide(a) &&
  isRide(b) &&
  a.mode === b.mode &&
  close(a.from, b.from, 300) &&
  Math.abs(a.dep - b.dep) < 90_000 &&
  (a.train?.no && b.train?.no ? String(a.train.no) === String(b.train.no) : String(a.short || a.name || '') === String(b.short || b.name || ''));
// The same step: a ride on the same run to the same stop; a walk or YouBike between the same places.
export const sameLeg = (a, b) => (isRide(a) ? sameRun(a, b) && close(a.to, b.to, 300) : a?.mode === b?.mode && close(a.from, b.from, 200) && close(a.to, b.to, 200));

// One other way against the plan under way at step i. → a branch, or null:
// { n, kind: 'off' (on the same run, off elsewhere) | 'after' (another way
// from where step n-1 ends), at (where it parts), legs, arr }.
export function branchOf(plan, i, other, now = Date.now()) {
  const a = plan?.legs || [];
  const b = other?.legs || [];
  if (!a.length || !b.length || !(other.arr > now)) return null;
  let n = 0;
  while (n < a.length && n < b.length && sameLeg(a[n], b[n])) n++;
  // (The same way, or one whose tail is only a step shorter: nothing to switch to.)
  if (n >= b.length || n >= a.length) return null;
  // Its own rides ahead still to be caught.
  if (b.slice(n + 1).some(l => isRide(l) && l.dep < now - 60_000)) return null;
  if (n >= i && sameRun(a[n], b[n]) && !close(a[n].to, b[n].to, 300) && b[n].arr > now + 60_000) return { n, kind: 'off', at: b[n].to?.name || '', legs: b, arr: other.arr };
  // (Another way from the step you're on, from where you are: on foot, or back on the YouBike.)
  if (n === i && other.here && !isRide(a[i])) return { n, kind: 'here', at: '', legs: b, arr: other.arr };
  // (Another way after the step you're on, or after one still ahead; never one that parted behind you.)
  if (n > i && n >= 1 && !(isRide(b[n]) && b[n].dep < now - 60_000)) return { n, kind: 'after', at: a[n - 1].to?.name || '', legs: b, arr: other.arr };
  return null;
}

// 走路到站 (feedback: "I don't wanna ride bike, I want to walk to the stop"): a way's first
// YouBike from step `from` on walked instead, the whole stretch from where its walk to the bike
// starts to where its walk from it ends (a straight line by the streets' 1.3, as the planner
// guesses). On the step you're on (`pos`: where you are), it's from you, now: never to the dock
// first (feedback: "you don't have to force someone to walk to the YouBike station when they
// are walking to the stop"). Kept only when it still catches the ride after it and is at most
// WALK_MAX long; with nothing after it, it gets there when the walk does. → a way, or null
// (`here`: it starts on the step you're on).
const WALK_MAX = 30 * 60;
export function onFoot(p, from = 0, { pos = null, now = Date.now() } = {}) {
  const legs = p?.legs || [];
  const k = legs.findIndex((l, j) => j >= from && l.mode === 'bike');
  if (k < 0) return null;
  let a = k;
  while (a > from && legs[a - 1].mode === 'walk') a--;
  // (A ride between you and the bike: from its stop, where you'll be.)
  if (legs.slice(from, a).some(isRide)) return onFoot(p, a, { now });
  let z = k;
  while (z + 1 < legs.length && (legs[z + 1].mode === 'walk' || legs[z + 1].mode === 'bike')) z++;
  const here = a === from && pos?.lat != null;
  const start = here ? { name: '', lat: pos.lat, lon: pos.lon } : legs[a].from;
  const end = legs[z].to;
  if (start?.lat == null || end?.lat == null) return null;
  const m = meters(start.lat, start.lon, end.lat, end.lon);
  const dur = walkSec(m);
  if (dur > WALK_MAX) return null;
  const dep = here ? now : legs[a].dep;
  const walk = { mode: 'walk', foot: true, from: start, to: end, dur, dist: Math.round(m * 1.3), dep, arr: dep + dur * 1000, straight: true };
  const next = legs[z + 1];
  if (next && (!isRide(next) || walk.arr > next.dep - 60_000)) return null;
  return { legs: [...legs.slice(0, a), walk, ...legs.slice(z + 1)], dep: p.dep, arr: next ? p.arr : walk.arr, foot: true, ...(here ? { here: true } : {}) };
}

// Every branch still open at step i, soonest there first, one per way: the ways it was picked
// from, and each of them (the plan under way too) walked instead of a YouBike ahead, from you
// when the step you're on is the walk to it, or the bike not yet ridden (`phase` 'on': riding).
// `late`: how far behind its plan the step you're on is (a late bus): what follows it is that much later too.
export function branchesOf(plan, i, now = Date.now(), { pos = null, phase = '', late = 0 } = {}) {
  const seen = new Set();
  const l = plan?.legs?.[i];
  const from = l && (l.mode === 'walk' || (l.mode === 'bike' && phase !== 'on')) ? i : i + 1;
  // (On a bus or train the walk starts at its stop, never from you on board: measured from there it
  // was hours long, and walking was never offered on a ride. 12-29.)
  const at = from === i ? pos : null;
  return [...(plan?.branches || []), plan]
    .flatMap(o => [o, onFoot(o, from, { pos: at, now })])
    .filter(Boolean)
    .map(o => branchOf(plan, i, o, now - late))
    .filter(Boolean)
    .sort((x, y) => x.arr - y.arr)
    .filter(x => {
      const k = x.legs.map(l => `${l.mode}:${l.short || l.name || ''}:${l.to?.name || ''}`).join('|');
      return !seen.has(k) && seen.add(k);
    });
}

// The plans a navigated one was picked from, kept with it: those that share
// its start (any step), at most 5, without their own branches.
export function keepBranches(p, others = []) {
  const list = others.filter(o => o && o !== p && o.legs?.length && sameLeg(o.legs[0], p.legs[0])).slice(0, 5);
  return list.map(o => ({ legs: o.legs, dep: o.dep, arr: o.arr }));
}

// A branch's way from where it parts, short: each ride by its name (台鐵, 7302), a YouBike, a walk in
// place of one (走路); the same name twice in a row once, with its changes (台鐵（換車）).
const rideName = l => (l.mode === 'tra' ? W('台鐵', 'TRA') : l.mode === 'hsr' ? W('高鐵', 'HSR') : `${l.short || l.name || ''}`.trim() || W('公車', 'Bus'));
export function branchWay(b) {
  const said = b.legs.slice(b.kind === 'off' ? b.n + 1 : b.n).map(l => (isRide(l) ? rideName(l) : l.mode === 'bike' ? 'YouBike' : l.foot ? W('走路', 'Walk') : '')).filter(Boolean);
  const out = [];
  for (const x of said) {
    const last = out.at(-1);
    if (last?.name === x) last.n++;
    else out.push({ name: x, n: 1 });
  }
  return out.length ? out.map(x => (x.n > 1 ? W(x.n > 2 ? `${x.name}（換 ${x.n - 1} 次）` : `${x.name}（換車）`, `${x.name} (${x.n - 1} change${x.n > 2 ? 's' : ''})`) : x.name)).join(' → ') : W('走路', 'Walk');
}
