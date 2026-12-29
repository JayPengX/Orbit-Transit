// A trip under way changed (編輯行程, 改下車站), and the way on from each of its stops: found whole
// first, the trip itself never touched here. tab-map shows what a change comes to (when you'd be
// there) and only then puts it in; one that can't be found is null, and the trip goes on as it was
// (12-29: a tap changed the trip at once, and a planner that couldn't be read put a walk of
// kilometres in its place).
//
// `ask(from, to, at)`: the planner (planner.mjs planTrip); `keep(from, places, at)`: on by the
// YouBike you have (plan.mjs keepBike), or null; `ebike`: 偏好電輔車.
import { finish, ownPick } from './plan.mjs';
import { lastRound } from './steady.mjs';
import { meters, walkGuess, isRide } from './util.mjs';

export const place = x => ({ name: x.name || '', lat: x.lat, lon: x.lon, ...(x.gid ? { gid: x.gid } : {}) });
const NEXT_DOOR_M = 400;
const WALK_M = 1500;

// On foot from one place to the next.
export function walkPlan(from, to, at) {
  const { dist, sec: dur } = walkGuess(meters(from.lat, from.lon, to.lat, to.lon));
  return finish({ src: 'walk', legs: [{ mode: 'walk', from: { name: from.name || '', lat: from.lat, lon: from.lon }, to: { name: to.name || '', lat: to.lat, lon: to.lon }, dep: at, arr: at + dur * 1000, dur, dist, straight: true }] });
}
// The best way from a place, leaving at `at`: the planner's; a walk where it's next door, or near
// with nothing else found. Nothing found further than that: null, never a long walk in its place.
export async function hop(from, to, at, { ask, ebike = false }) {
  const d = meters(from.lat, from.lon, to.lat, to.lon);
  if (d < NEXT_DOOR_M) return walkPlan(from, to, at);
  const o = await Promise.resolve(ask(from, to, at)).catch(() => null);
  const best = ownPick((await lastRound(o).catch(() => null))?.plans || o?.plans || [], ebike);
  return best?.legs?.length ? best : d <= WALK_M ? walkPlan(from, to, at) : null;
}
// The stretches after a trip's stops, each from when the one before gets in. `parked`: on by the
// YouBike left at the stop. → [plan…], or null when one finds nothing.
export async function laterOf(p, { parked = false, ...deps }) {
  const then = p.then || [];
  let from = p.dest || p.legs.at(-1).to;
  if (parked && then.length) return (await deps.keep(from, then, p.arr)) || null;
  const out = [];
  let at = p.arr;
  for (const x of then) {
    const q = await hop(from, x, at, deps);
    if (!q) return null;
    out.push(q);
    from = x;
    at = q.arr;
  }
  return out;
}
const samePlace = (a, b) => a?.lat === b?.lat && a?.lon === b?.lon;
export const parkedAt = plan => plan.legs.some(l => l.mode === 'bike' && l.park);
const endOf = (later, arr) => later?.at(-1)?.arr ?? arr;

// The trip under way (`n`: { plan, i, phase, ride, here, from, stopAt, bike }) to these places
// instead. `from`: the first stop of the ride you're on you can still get off at; `stopAt(k)`: when
// it's at one; `bike`: on a YouBike now. → what it comes to, or null:
//   how 'after': only the places after this one: { then, later }
//   how 'off': on a bus or train, off at stop `k` (null: where it was): { k, rest, then, later }
//   how 'new': from where you are: { plan } (its places with it)
// each with `arr`, when you're at the last, and `legs`, the way from here.
export async function findEdit(n, places, deps) {
  const [first, ...rest] = places.map(place);
  if (!first) return null;
  const { plan } = n;
  const leg = plan.legs[n.i];
  if (samePlace(first, plan.dest || plan.legs.at(-1).to)) {
    const later = await laterOf({ ...plan, then: rest }, { ...deps, parked: parkedAt(plan) });
    return later && { how: 'after', dest: first, then: rest, later, arr: endOf(later, plan.arr), legs: [...plan.legs.slice(n.i), ...later.flatMap(q => q.legs)] };
  }
  if (n.phase === 'on' && isRide(leg)) return findOff(n, first, rest, deps);
  if (!n.here) return null;
  const now = Date.now();
  const from = { name: deps.hereName || '', lat: n.here.lat, lon: n.here.lon };
  const kept = n.bike ? await deps.keep(from, [first, ...rest], now) : null;
  const p = kept ? { ...kept[0], keep: true } : await hop(from, first, now, deps);
  if (!p) return null;
  const later = kept ? kept.slice(1) : await laterOf({ ...p, dest: first, then: rest }, deps);
  return later && { how: 'new', plan: { ...p, dest: first, then: rest, later }, later, arr: endOf(later, p.arr), legs: [p, ...later].flatMap(q => q.legs) };
}
// Off the ride at the stop nearest the place, or where you were getting off, whichever has you
// there sooner; `at`: this stop alone (改下車站).
export async function findOff(n, first, then, deps, at = null) {
  const leg = n.plan.legs[n.i];
  const rs = n.ride;
  const tryAt = async k => {
    const st = k == null ? leg.to : rs.stops[k];
    const t = (k == null ? null : n.stopAt(k)) ?? leg.arr;
    const q = await hop({ name: st.name, lat: st.lat, lon: st.lon }, first, t, deps);
    return q && { k, stop: st.name, rest: q.legs, arr: q.arr };
  };
  let ks = [at];
  if (at == null && rs) {
    let near = n.from;
    const far = k => meters(rs.stops[k].lat, rs.stops[k].lon, first.lat, first.lon);
    for (let k = n.from; k < rs.stops.length; k++) if (far(k) < far(near)) near = k;
    ks = [...new Set([near, rs.j])].filter(k => k >= n.from && k < rs.stops.length);
  }
  const best = (await Promise.all(ks.map(tryAt))).filter(Boolean).sort((a, b) => a.arr - b.arr)[0];
  if (!best) return null;
  const ride = { ...leg, to: { name: best.stop }, arr: best.k == null ? leg.arr : (n.stopAt(best.k) ?? leg.arr) };
  const later = await laterOf({ dest: first, legs: best.rest, arr: best.arr, then }, deps);
  return later && { how: 'off', dest: first, then, later, ...best, arr: endOf(later, best.arr), legs: [ride, ...best.rest, ...later.flatMap(q => q.legs)] };
}
