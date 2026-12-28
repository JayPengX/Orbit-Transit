// 換個站上下車: a plan's bus left at (or boarded at) another stop of its own
// way, when the way on from it (on foot, or by YouBike) makes that stop the
// better one. A planner picks a bus's stops for a walk: off at the stop a
// little nearer the place, even when the bus goes 12 minutes round a loop
// to it, and the walk is then ridden by YouBike anyway (feedback, 12-28:
// off at the loop's far stop and a bike back, when the stop before the loop
// with a bike from there was the plan). So the other stops of the same run
// are each tried, the ride to them timed as a share of the plan's own ride
// (the planner's ride time is the one that's right; only the shares are
// ours), and what follows is a walk that withBikes may ride as it does any
// other (bikeFromRail, bikeToRail). The ranking decides; this only makes
// sure the plan it should pick is there to pick.
//
//   offElsewhere  the plan's last bus left at other stops (pure: way given)
//   onElsewhere   the plan's first bus boarded at other stops (pure)
//   otherStops    both, for a list of plans, the ways asked for (the planner)

import { meters, walkSec, isRide } from './util.mjs';
import { finish, walkLeg, rideSec, DOCK_SEC } from './plan.mjs';
import { rideTime, wayAt } from './live.mjs';

// Further than this from the place, a stop isn't one to get off at for it.
const NEAR_M = 2500;
// A minute on foot counts as a minute and a half (live.mjs bestStops' own
// weight); a YouBike costs its ride, the two docks and a few minutes to the
// station and from it.
const ON_FOOT = 1.5;
const BIKE_EXTRA_SEC = 2 * DOCK_SEC + 180;
// What getting from a stop to a place m metres off (or to it from there) costs, in seconds.
export const endCost = (m, bike) => Math.min(walkSec(m) * ON_FOOT, bike && m > 500 ? rideSec(m) + BIKE_EXTRA_SEC : Infinity);
// Another stop is tried only when it looks this much better.
const BETTER_SEC = 120;
// How many other stops to offer, per plan and end.
const MAX = 2;

const ok = s => s?.lat != null && s?.lon != null;
const nearest = (stops, pt, from = 0, to = stops.length) => {
  let best = -1;
  for (let k = from; k < to; k++) if (ok(stops[k]) && (best < 0 || meters(pt.lat, pt.lon, stops[k].lat, stops[k].lon) < meters(pt.lat, pt.lon, stops[best].lat, stops[best].lon))) best = k;
  return best;
};
const place = s => ({ name: s.name, lat: s.lat, lon: s.lon });
// A bus leg's stops' path, for the map (the planner's own line belongs to its own stops).
const pathOf = (w, a, b) => w.stops.slice(a, b + 1).filter(ok).map(s => [s.lat, s.lon]);

// The ride from stop a to stop b as a share of the plan's ride from i to j
// (its own minutes, `dur` seconds), in seconds.
function share(x, a, b, i, j, dur, at) {
  const whole = rideTime(x.w, i, j, x.sched, at);
  const part = rideTime(x.w, a, b, x.sched, at);
  if (!(whole > 0) || !(part >= 0)) return null;
  return Math.round((part * dur) / whole);
}

// `p`: a plan; `d`: where it goes; `x`: its last bus's way and stop
// ({ w, i, sched }: live.mjs wayAt). → up to MAX plans, the same bus left at
// another stop and walked on from there (withBikes rides that walk where a
// bike is better), each better by the estimate than the stop the plan has.
export function offElsewhere(p, d, x, { bike = true } = {}) {
  const b = p.legs.findLastIndex(isRide);
  const l = p.legs[b];
  if (b < 0 || l.mode !== 'bus' || !x?.w || !ok(l.to) || l.dep == null || l.arr == null) return [];
  // (What comes after it is only the way on to the place: no ride after it.)
  if (p.legs.slice(b + 1).some(isRide)) return [];
  const { w, i } = x;
  const j = nearest(w.stops, l.to, i + 1);
  if (j < 0 || meters(l.to.lat, l.to.lon, w.stops[j].lat, w.stops[j].lon) > 400) return [];
  const dur = Math.max(60, Math.round((l.arr - l.dep) / 1000));
  const own = dur + endCost(meters(w.stops[j].lat, w.stops[j].lon, d.lat, d.lon), bike);
  const cands = [];
  for (let k = i + 1; k < w.stops.length; k++) {
    const s = w.stops[k];
    if (k === j || !ok(s)) continue;
    const m = meters(s.lat, s.lon, d.lat, d.lon);
    if (m > NEAR_M) continue;
    const ride = k < j ? share(x, i, k, i, j, dur, l.dep) : (() => {
      const more = share(x, j, k, i, j, dur, l.dep);
      return more == null ? null : dur + more;
    })();
    if (ride == null || ride < 60) continue;
    const cost = ride + endCost(m, bike);
    if (cost <= own - BETTER_SEC) cands.push({ k, ride, cost });
  }
  // (One stop of a kind: the best few, never two next to each other.)
  const picked = [];
  for (const c of cands.sort((a1, a2) => a1.cost - a2.cost)) if (picked.length < MAX && !picked.some(q => Math.abs(q.k - c.k) <= 1)) picked.push(c);
  return picked.map(({ k, ride }) => {
    const s = w.stops[k];
    const { poly, fmt, path, ...rest } = l;
    const bus = { ...rest, to: place(s), arr: l.dep + ride * 1000, dur: ride, stops: k - i, dist: Math.round(meters(l.from.lat, l.from.lon, s.lat, s.lon) * 1.3), path: pathOf(w, i, k) };
    const walk = walkLeg(s, d, bus.arr);
    return finish({ ...p, src: p.src, legs: [...p.legs.slice(0, b), bus, ...(walk.dist > 20 ? [walk] : [])] });
  });
}

// The same for where the plan's first bus is boarded: another stop of its
// way nearer you, or one further on that a bike gets you to (on the same
// bus, later there: you set out later). `o`: where you set out.
export function onElsewhere(p, o, x, { bike = true } = {}) {
  const b = p.legs.findIndex(isRide);
  const l = p.legs[b];
  if (b < 0 || l.mode !== 'bus' || !x?.w || !ok(l.from) || !ok(l.to) || l.dep == null || l.arr == null) return [];
  // (Only a walk or a ride of your own before it; one caught further on by bike already is chase.mjs's.)
  if (l.chase) return [];
  const { w, i } = x;
  const j = nearest(w.stops, l.to, i + 1);
  if (j < 0) return [];
  const dur = Math.max(60, Math.round((l.arr - l.dep) / 1000));
  const own = dur + endCost(meters(o.lat, o.lon, w.stops[i].lat, w.stops[i].lon), bike);
  const cands = [];
  for (let k = 0; k < j; k++) {
    const s = w.stops[k];
    if (k === i || !ok(s)) continue;
    const m = meters(o.lat, o.lon, s.lat, s.lon);
    if (m > NEAR_M) continue;
    // (Seconds the bus is there after it's at the plan's stop: before it, less than nothing.)
    const at = k > i ? share(x, i, k, i, j, dur, l.dep) : (() => {
      const back = share(x, k, i, i, j, dur, l.dep);
      return back == null ? null : -back;
    })();
    if (at == null || dur - at < 60) continue;
    const cost = dur - at + endCost(m, bike);
    if (cost <= own - BETTER_SEC) cands.push({ k, at, cost });
  }
  const picked = [];
  for (const c of cands.sort((a1, a2) => a1.cost - a2.cost)) if (picked.length < MAX && !picked.some(q => Math.abs(q.k - c.k) <= 1)) picked.push(c);
  return picked.map(({ k, at }) => {
    const s = w.stops[k];
    // (Its live times and the later buses were the old stop's: the later ones
    // moved with it, the live ones gone, never shown as live at a stop they weren't seen at.)
    const { poly, fmt, path, live, seen, nextP, nextSeen, ...rest } = l;
    const dep = l.dep + at * 1000;
    const bus = { ...rest, from: place(s), dep, dur: Math.round((l.arr - dep) / 1000), stops: j - k, dist: Math.round(meters(s.lat, s.lon, l.to.lat, l.to.lon) * 1.3), path: pathOf(w, k, j), route: { ...l.route, stopUID: s.uid }, ...(Array.isArray(l.next) ? { next: l.next.map(t => t + at * 1000) } : {}) };
    const walk = walkLeg(o, s, 0);
    const legs = [...(walk.dist > 20 ? [{ ...walk, dep: dep - 60_000 - walk.dur * 1000, arr: dep - 60_000 }] : []), bus, ...p.legs.slice(b + 1)];
    return finish({ ...p, src: p.src, legs });
  });
}

// A list's plans with their buses on and off at the other stops worth it.
// Each line's way asked once (from the packs, as chase.mjs's). `routes`: at
// most this many lines looked at. → the new plans only.
export async function otherStops(plans, o, d, { bike = true, routes = 6, way = wayAt } = {}) {
  const ends = [];
  for (const p of plans) {
    if (!p?.legs?.length || p.legs.some(l => l.placeholder)) continue;
    const rs = p.legs.filter(isRide);
    const first = rs[0];
    const last = rs.at(-1);
    if (last?.mode === 'bus' && last.route?.uid) ends.push({ p, l: last, off: true });
    if (first?.mode === 'bus' && first.route?.uid && !p.legs.slice(0, p.legs.indexOf(first)).some(isRide)) ends.push({ p, l: first, off: false });
  }
  const key = l => `${l.route.uid}|${l.route.dir}|${l.route.stopUID}`;
  const keys = [...new Set(ends.map(e => key(e.l)))].slice(0, routes * 2);
  const ways = new Map();
  await Promise.all(keys.map(async k => {
    const e = ends.find(x => key(x.l) === k);
    ways.set(k, await way(e.l).catch(() => null));
  }));
  const out = [];
  const seen = new Set();
  for (const e of ends) {
    const x = ways.get(key(e.l));
    if (!x) continue;
    for (const q of e.off ? offElsewhere(e.p, d, x, { bike }) : onElsewhere(e.p, o, x, { bike })) {
      const sig = q.legs.map(l => `${l.mode}:${l.short || l.name || ''}:${l.from?.name || ''}>${l.to?.name || ''}@${Math.round((l.dep || 0) / 60_000)}`).join('|');
      if (!seen.has(sig)) seen.add(sig), out.push(q);
    }
  }
  return out;
}
