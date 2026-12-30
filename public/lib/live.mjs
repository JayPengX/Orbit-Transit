// Plans made from what the buses are doing now, not only their timetables
// (Taiwan's buses are seldom on time): TDX's estimates (N1, refreshed by the
// proxy every 25 s) at the stop a plan boards, matched to its route.
//
//   adjustPlan  a planner's plan with its buses re-timed: the bus you'd
//               really catch, the rest of the trip moved with it, a train
//               after it marked when it would now be missed
//   busLink     the direct buses from around one point to around another,
//               when the next ones come (a train's last station to the
//               place: 青嵐 → 7302 → 示範高中)

import { tdx, rows } from './api.mjs';
import { routeStops, routeSchedule, stopTimes, routeCity, runsOn, busEtaMended } from './bus.mjs';
import { stationsAround, etaAround, etaStops } from './near.mjs';
import { finish, walkLeg, chaseHold, endCost, bikeWaySec, placeholder, BIKE_REACH_M } from './plan.mjs';
import { stoppedNow, ensureBus, routeStatus } from './service.mjs';
import { meters, zh, tw, twAt, addDays, etaAge, etaOld, ETA_GHOST, routeNorm, sameRoute, isRide, RAIL } from './util.mjs';

import { W } from '#kit/lang.mjs';
const MIN = 60_000;
const FIELDS = '$select=StopUID,StopName,RouteUID,RouteName,Direction,EstimateTime,StopStatus,NextBusTime,IsLastBus,Estimates,DataTime';

// Every bus due at the stops within r metres of a point (one TDX ask, shared
// for 20 s by everyone near the same ~10 m).
export async function etaNear(lat, lon, r = 150) {
  const j = await tdx(`advanced/v2/Bus/EstimatedTimeOfArrival/NearBy?$spatialFilter=nearby(${lat.toFixed(4)},${lon.toFixed(4)},${r})&${FIELDS}&$top=300`, { fresh: 'live' });
  return rows(j);
}

// A route's buses at those stops, as moments: [{ at, last, plate }], and
// whether it isn't running (末班已過, 今日未營運): only when no row of it
// there still is (the other way's last bus gone says nothing of yours).
export function liveTimes(list, name, now = Date.now(), { dir = null, routeUID = '' } = {}) {
  const mine = list.filter(r => (routeUID ? r.RouteUID === routeUID : sameRoute(zh(r.RouteName), name)) && (dir == null || Number(r.Direction) === dir));
  const times = [];
  let off = 0;
  // (Its operator's notice that it isn't running today: 今日未營運, but for a bus already on the road.)
  const said = r => (Number(r.StopStatus) || 0) !== 0 && !(r.Estimates || []).length && stoppedNow(r.RouteUID, zh(r.RouteName), now);
  const status = r => (said(r) ? 4 : Number(r.StopStatus) || 0);
  const running = mine.some(r => ![3, 4].includes(status(r)));
  for (const r of mine) {
    const st = status(r);
    // (From when TDX made the estimate, not from now: util.mjs etaAge.)
    const made = now - etaAge(r, now) * 1000;
    // (A tracker quiet for 15 minutes is no bus: util.mjs ETA_GHOST.)
    if ((etaOld(r, now) ?? 0) > ETA_GHOST) continue;
    if (r.EstimateTime != null && st === 0) times.push({ at: made + Number(r.EstimateTime) * 1000, last: r.IsLastBus === true, plate: r.PlateNumb || '' });
    for (const x of r.Estimates || []) if (Number.isFinite(Number(x.EstimateTime))) times.push({ at: made + Number(x.EstimateTime) * 1000, last: x.IsLastBus === true, plate: x.PlateNumb || '' });
    if (st === 1 && r.NextBusTime) times.push({ at: Date.parse(r.NextBusTime), last: r.IsLastBus === true, plate: '', planned: true });
    if (st === 3 || st === 4) off = st;
  }
  const seen = new Set();
  const uniq = times.filter(t => Number.isFinite(t.at) && !seen.has(Math.round(t.at / 30_000)) && seen.add(Math.round(t.at / 30_000))).sort((a, b) => a.at - b.at);
  return { found: mine.length > 0, times: uniq, off: uniq.length || running ? 0 : off };
}

// A planner's bus leg as the official route: Google names routes its own
// way (晨光七號經石梯大橋 is 晨光7號, 晨光七號經雲杉大橋 晨光7號支), which
// made a second card for the same bus, with Google's times and no live
// ones. The routes at the stop it boards whose name is like it, and of those
// the one that really runs from there to where it gets off (its stops):
// the leg gets that route's name, its id (for its live times) and which way.
export async function officialLeg(l, { near = stationsAround, stops = routeStops } = {}) {
  if (l.mode !== 'bus' || l.route?.uid || !l.from?.lat || !l.to?.lat) return l;
  const name = l.short || l.name;
  const sts = (await near(l.from.lat, l.from.lon)).filter(s => meters(s.lat, s.lon, l.from.lat, l.from.lon) <= 250);
  const cands = new Map();
  // Like it by name, or the same line by its number (晨光7號支 for 晨光七號經雲杉大橋).
  const stem = x => /^\D*\d+/.exec(routeNorm(x))?.[0] || '';
  const like = x => sameRoute(x, name) || sameRoute(x, l.name) || (stem(name) && /\d/.test(stem(name)) && stem(x) === stem(name));
  for (const s of sts) for (const x of s.stops) if (like(x.route)) cands.set(x.routeUID, x.route);
  if (!cands.size) return l;
  let best = null;
  await Promise.all(
    [...cands].slice(0, 5).map(async ([uid, route]) => {
      const ways = await stops({ uid, name: route, city: routeCity(uid) }, l.from).catch(() => []);
      const way = wayOf(ways, l.from, l.to);
      if (!way) return;
      const off = meters(way.w.stops[way.j].lat, way.w.stops[way.j].lon, l.to.lat, l.to.lon);
      const on = meters(way.w.stops[way.i].lat, way.w.stops[way.i].lon, l.from.lat, l.from.lon);
      // Gets off where the leg does (a route that turns off before it doesn't).
      // (Or its very name, as many stops on, a little further: Google has
      // 晨光7號支 to 雲谷火車站, its 雲谷 stop 900 m off, at a 07:30 the
      // timetable doesn't have; unmatched, that time stood.)
      const same = routeNorm(route) === routeNorm(name) && Number(l.stops) > 0 && Math.abs(way.j - way.i - Number(l.stops)) <= 1;
      if (off > (same ? 1200 : 300) || on > 250) return;
      // The same name first (晨光7號 over 晨光7號支 for 晨光七號), then the closest stops.
      // And as many stops between as the planner said (the branch that crosses
      // the other bridge has its own count).
      const cost = on + off + (routeNorm(route) === routeNorm(name) ? 0 : 150) + (Number(l.stops) > 0 ? Math.abs(way.j - way.i - Number(l.stops)) * 60 : 0);
      if (!best || cost < best.cost) best = { cost, uid, route, way };
    })
  );
  if (!best) return l;
  const bs = best.way.w.stops[best.way.i];
  return { ...l, name: best.route, short: best.route, said: name !== best.route ? name : undefined, headsign: l.headsign || best.way.w.headsign, route: { uid: best.uid, city: routeCity(best.uid), dir: best.way.w.dir, stopUID: bs.uid } };
}
// Every bus of a planner's plan as its official route, and the timetable's
// bus at that stop instead of the planner's guess (the rest of the trip
// moved with it); what the buses are doing now comes after (adjustPlan).
export async function officialPlan(plan, now = Date.now(), opts = {}) {
  if (!plan.legs.some(l => l.mode === 'bus' && !l.route?.uid)) return plan;
  const legs = await Promise.all(plan.legs.map(l => officialLeg(l, opts).catch(() => l)));
  if (legs.every((l, i) => l === plan.legs[i])) return plan;
  const schedule = opts.schedule || routeSchedule;
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    // (Soon ones too: a planner's 07:28 for 晨光7號 at 示範路口, whose
    // timetable has 07:55 and no bus on the road for it, stood as 時刻表 07:28;
    // a bus really coming is put on after, adjustPlan.)
    if (l.mode !== 'bus' || !l.route?.uid || l === plan.legs[i]) continue;
    const sched = await schedule({ uid: l.route.uid, name: l.short, city: l.route.city }, l.from).catch(() => []);
    const ways = await (opts.stops || routeStops)({ uid: l.route.uid, name: l.short, city: l.route.city }, l.from).catch(() => []);
    const w = ways.find(x => x.dir === l.route.dir);
    const k = w ? w.stops.findIndex(x => x.uid === l.route.stopUID) : -1;
    if (k < 0) continue;
    const ready = (legs[i - 1]?.arr ?? l.dep) - 30_000;
    const t = departuresAt(sched, w, k, ready, 1)[0];
    // (However far off: a planner's 07:27 for 晨光7號支 there, whose timetable says 08:27, is no bus at all.)
    if (t == null || Math.abs(t - l.dep) < MIN) continue;
    const delta = t - l.dep;
    for (let a = i; a < legs.length; a++) {
      if (a > i && RAIL.has(legs[a].mode)) break;
      legs[a] = { ...legs[a], dep: legs[a].dep + delta, arr: legs[a].arr + delta };
    }
    // The way to the first ride: leave so as to be there a minute before it.
    if (!legs.slice(0, i).some(isRide)) for (let a = 0; a < i; a++) legs[a] = { ...legs[a], dep: legs[a].dep + delta, arr: legs[a].arr + delta };
  }
  return finish({ ...plan, legs });
}

// One plan, its first two buses re-timed by what TDX says now. Only for
// buses due within the next 90 minutes (further out, estimates mean
// nothing). The plan comes back unchanged when TDX has nothing for it.
// A route's departures at the i-th stop of one way on a day, as moments:
// the timetable's own times there, or (公路客運 often lists only when a bus
// leaves its first stop, the same time at every stop) the first stop's plus
// the ride from it; else its headway (every 15–20 minutes) from `after`.
// A stop the timetable doesn't time itself: no times of its own, or the
// first stop's again (公路客運). Its times are then the first stop's plus a
// ride guessed from the distance.
const guessedAt = (here, first) => !here.length || (first.length > 0 && first.join() === here.join());
export function departuresAt(sched, w, i, after, n = 4) {
  if (!sched?.length) return [];
  const d = tw(after);
  const at = k => stopTimes(sched, { stopUID: w.stops[k].uid, name: w.stops[k].name, dir: w.dir }, d.date, d.dow);
  const here = at(i);
  let times = here.times;
  let shift = 0;
  if (i > 0) {
    const first = at(0).times;
    if (guessedAt(here.times, first)) {
      times = first;
      shift = rideTime(w, 0, i, sched) * 1000;
    }
  }
  const out = times.map(hm => twAt(d.date, hm.slice(0, 5)) + shift).filter(t => t >= after).sort((x, y) => x - y);
  const f = here.every.find(x => x.from <= d.hm && d.hm <= x.to);
  const gap = f ? ((f.min || f.max) + (f.max || f.min)) / 2 : 0;
  // (Every so often: as many as asked, while it still runs that way.)
  const end = f?.to ? twAt(d.date, String(f.to).slice(0, 5)) : Infinity;
  while (gap && out.length < n && (out.at(-1) ?? after) + gap * MIN <= end) out.push((out.at(-1) ?? after) + gap * MIN);
  return out.slice(0, n);
}

// The timetable at the i-th stop of a way on a day, as the route sheet's
// 時刻表 shows it: the stop's own times, or where it has none of its own
// (公路客運's, and most of 台北, 新北, 桃園, 台中: only when a bus leaves its
// first stop) the first stop's plus the ride there, said as estimated
// (`guess`); its headways as they are. (988 at a stop past its first said
// 沒有排班資料; feedback.) → { times: ['HH:MM'], every, guess }
export function stopTable(sched, w, i, date, dow) {
  const at = k => stopTimes(sched || [], { stopUID: w.stops[k].uid, name: w.stops[k].name, dir: w.dir }, date, dow);
  const here = at(i);
  if (i > 0) {
    const first = at(0).times;
    if (first.length && guessedAt(here.times, first)) {
      const shift = Math.round(rideTime(w, 0, i, sched) / 60);
      // (Past midnight as 24:13: tonight's last runs stay at the end, still to come.)
      const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const times = [...new Set(first.map(t => hhmm(Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + shift)))].sort();
      return { times, every: here.every, guess: true };
    }
  }
  return { ...here, guess: false };
}

// The next scheduled bus at the i-th stop of a way from `after`, today or
// the nearest day it runs: { at, day } (day 0 today, 1 tomorrow…), or null
// (no timetable for it this coming week).
export function nextRun(sched, w, i, after, days = 7) {
  if (!sched?.length) return null;
  const d = tw(after).date;
  for (let k = 0; k <= days; k++) {
    const t = departuresAt(sched, w, i, k ? twAt(addDays(d, k), '00:00') : after, 1)[0];
    if (t != null) return { at: t, day: k };
  }
  return null;
}
// The timetable's next bus at stop i of a way that isn't a bus already seen
// further on (`lives`: each stop's live time): a bus at 石泉 early, its
// timetable time at 青崗路口 just behind it still to come, said 06:57 there
// between 08:40 and 進站中. A run whose time at the next stop with a bus
// coming is that bus's (25 minutes late to 10 early, as liveTrusted) is it,
// gone by: the run after it.
export function nextUnseen(sched, w, i, lives, now = Date.now()) {
  let p = nextRun(sched, w, i, now);
  const j = lives.findIndex((v, k) => k > i && v?.status === 0 && v.sec != null);
  if (j < 0) return p;
  const seen = now + lives[j].sec * 1000;
  for (let n = 0; p && p.day === 0 && n < 3; n++) {
    const there = nextRun(sched, w, j, p.at, 0);
    if (!there || there.at < seen - 25 * MIN || there.at > seen + 10 * MIN) break;
    p = nextRun(sched, w, i, p.at + MIN);
  }
  return p;
}
// The timetable's runs at stop i of a way from 2 minutes ago, each with the
// bus TDX sees coming that is it (`seen`: moments at that stop): a bus is the
// earliest run not yet taken it can be, 25 minutes late to 10 early (as
// liveTrusted). → [{ t, seen }] (seen: that bus's moment, or null).
export function runsSeen(sched, w, i, seen, now = Date.now(), n = 6) {
  const runs = departuresAt(sched, w, i, now - 2 * MIN, n + seen.length).map(t => ({ t, seen: null }));
  for (const a of [...seen].sort((x, y) => x - y)) {
    const r = runs.find(x => x.seen == null && x.t >= a - 25 * MIN && x.t <= a + 10 * MIN);
    if (r) r.seen = a;
  }
  return runs;
}
// The bus a ride was timed for (`dep`: its time at the stop) as TDX sees it
// now: the moment it's really there, or null (not seen; nothing to go by).
// Without a timetable, the first bus seen within that window of it.
// (Feedback: the bus 2 minutes away and the trip still on the
// timetable's time, saying hurry and you'll make it.)
export function seenAt(sched, w, i, seen, dep, now = Date.now()) {
  if (sched?.length && w) return runsSeen(sched, w, i, seen, now).find(x => Math.abs(x.t - dep) < MIN)?.seen ?? null;
  return [...seen].sort((x, y) => x - y).find(a => dep >= a - 25 * MIN && dep <= a + 10 * MIN) ?? null;
}
// The first run at stop i you can be there for (`ready`) that isn't a bus
// already seen: { at, live } (live: a seen bus's moment), or null.
export function nextCatchable(sched, w, i, seen, ready, now = Date.now()) {
  const live = [...seen].sort((x, y) => x - y).find(a => a >= ready - 30_000);
  const run = sched?.length && w ? runsSeen(sched, w, i, seen, now, 12).find(x => x.seen == null && x.t >= ready - 30_000) : null;
  if (live != null && (!run || live <= run.t + MIN)) return { at: live, live: true };
  return run ? { at: run.t, live: false } : null;
}

// Whether a live estimate (a bus due at the stop at `at`) is a bus in
// service: one the timetable has due about then (25 minutes late at most, 10
// early). A driver resting with the tracker on shows a bus 'coming' at the
// terminal long before it leaves. No timetable for the way: taken as it is.
//
// A stop the timetable doesn't time (晨光7號 to 星河 lists 雲谷醫院 →
// 月牙廠 only; 蘆花 on is the first stop's time plus a ride guessed from the
// distance, often 10 minutes slower than the bus): a bus is in service if a
// run left the first stop by then (10 minutes' grace) and it's no later than
// that ride and 25 minutes. A bus seen at 青瓷 at 17:49, its guessed 18:00,
// is the 17:00 from 雲谷醫院, not a bus resting.
export function liveTrusted(sched, w, i, at) {
  if (!sched?.length || !nextRun(sched, w, 0, at - 86_400_000)) return true;
  // (The 25 minutes before it may be yesterday's: a bus at 00:20 is today's 00:20.)
  const from = at - 25 * MIN;
  const t = departuresAt(sched, w, i, from, 1)[0] ?? (tw(from).date !== tw(at).date ? departuresAt(sched, w, i, twAt(tw(at).date, '00:00'), 1)[0] : undefined);
  if (t != null && t <= at + 10 * MIN) return true;
  if (i === 0) return false;
  const d = tw(at);
  const times = k => stopTimes(sched, { stopUID: w.stops[k].uid, name: w.stops[k].name, dir: w.dir }, d.date, d.dow).times;
  if (!guessedAt(times(i), times(0))) return false;
  const left = departuresAt(sched, w, 0, at - rideTime(w, 0, i, sched) * 1000 - 25 * MIN, 1)[0];
  return left != null && left <= at + 10 * MIN;
}

// An official bus leg's way and stop on it, with its timetable: { w, i, sched }, or null.
export async function wayAt(l, { stops = routeStops, schedule = routeSchedule } = {}) {
  if (!l.route?.uid) return null;
  const route = { uid: l.route.uid, name: l.short || l.name, city: l.route.city || routeCity(l.route.uid) };
  const [ways, sched] = await Promise.all([stops(route, l.from).catch(() => []), schedule(route, l.from).catch(() => [])]);
  const w = ways.find(x => x.dir === l.route.dir && x.stops.some(y => y.uid === l.route.stopUID));
  return w ? { w, i: w.stops.findIndex(y => y.uid === l.route.stopUID), sched } : null;
}

// Which way of a route a ride is, and its stops: the way where the stop
// nearest where you get on comes before the one nearest where you get off.
export function wayOf(ways, from, to) {
  let best = null;
  for (const w of ways) {
    const d = s => meters(s.lat, s.lon, from.lat, from.lon);
    const i = w.stops.reduce((a, s, k) => (d(s) < d(w.stops[a]) ? k : a), 0);
    const e = s => meters(s.lat, s.lon, to.lat, to.lon);
    let j = -1;
    for (let k = i + 1; k < w.stops.length; k++) if (j < 0 || e(w.stops[k]) < e(w.stops[j])) j = k;
    if (j < 0) continue;
    const cost = d(w.stops[i]) + e(w.stops[j]);
    if (!best || cost < best.cost) best = { w, i, j, cost };
  }
  return best;
}

// A bus ride's later buses (its card's times): TDX's estimates for that
// way at that stop, then its timetable there. `list`: the estimates near the
// stop (etaNear). Three, or `n`: the rest of that day's (a card's 下一班 offers them all).
export async function laterBuses(list, l, after, { now = Date.now(), stops = routeStops, schedule = routeSchedule, n = 3 } = {}) {
  const name = l.short || l.name;
  // Its own route (by id, else by its exact name) before a name like it: 晨光7號支 never takes 晨光7號's buses.
  const r = (l.route?.uid && list.find(x => x.RouteUID === l.route.uid)) || list.find(x => x.RouteUID && routeNorm(zh(x.RouteName)) === routeNorm(name)) || list.find(x => sameRoute(zh(x.RouteName), name) && x.RouteUID);
  if (!r) return [];
  const route = { uid: r.RouteUID, name: zh(r.RouteName), city: routeCity(r.RouteUID) };
  const [ways, sched] = await Promise.all([stops(route, l.from).catch(() => []), schedule(route, l.from).catch(() => [])]);
  const way = l.to?.lat != null ? wayOf(ways, l.from, l.to) : null;
  const lt = liveTimes(list, name, now, { routeUID: r.RouteUID, ...(way ? { dir: way.w.dir } : {}) });
  // Not running today (TDX's 今日未營運, or its operator's notice): no timetable times either.
  if (lt.off === 4 || (!lt.times.length && stoppedNow(r.RouteUID, route.name, now))) return [];
  const live = lt.times
    .map(t => t.at)
    .filter(t => t > after + MIN && (!way || liveTrusted(sched, way.w, way.i, t)));
  const out = [...live];
  if (way) for (const t of departuresAt(sched, way.w, way.i, after + MIN, n + 1)) if (out.length < n && !out.some(x => Math.abs(x - t) < 3 * MIN)) out.push(t);
  const day = tw(after).date;
  return out.filter(t => n <= 3 || tw(t).date === day).sort((x, y) => x - y).slice(0, n);
}
// The most of a day's later buses kept for a card's times.
const DAY_BUSES = 100;
// A plan's first bus, its later buses, when TDX gave no estimate for it (a
// trip later in the day; a planner's bus).
export async function busTimes(plan, { near = etaAround, now = Date.now() } = {}) {
  const l = plan.legs.find(isRide);
  if (!l || l.mode !== 'bus' || !l.from?.lat) return [];
  const list = await near(l.from.lat, l.from.lon, 150).catch(() => []);
  return laterBuses(list, l, l.dep, { now, n: DAY_BUSES });
}

// `start`: when you can set out (now, or the time asked): the bus you'd
// catch is the first you can be at the stop for from then, not from when the
// plan had you leave for the bus it was made around (it left at 19:05 for the
// timetable's 19:15, and skipped the live 19:06 a walk away; feedback). Without
// it, from the plan's own start.
export async function adjustPlan(plan, now = Date.now(), { near = etaAround, start = null, stops = routeStops, schedule = routeSchedule } = {}) {
  let legs = plan.legs.map(l => ({ ...l }));
  let changed = false;
  let miss = '';
  let off = '';
  // (Not running all day, not only its last bus gone: no plan at all, planner.mjs.)
  let dead = false;
  let lost = false;
  let done = 0;
  // Both buses' stops asked at once (one ask a city, not one a bus, one after
  // the other); a second bus moved past the 90 minutes just isn't used.
  const asked = new Map();
  for (const [i, l] of legs.entries()) {
    if (asked.size === 2) break;
    if (l.mode !== 'bus' || !l.from?.lat || l.dep == null) continue;
    if (l.dep > now + 120 * MIN || l.dep < now - 2 * MIN) break;
    const p = near(l.from.lat, l.from.lon, 150);
    p.catch(() => {});
    asked.set(i, p);
  }
  for (let i = 0; i < legs.length && done < 2; i++) {
    const l = legs[i];
    if (l.mode !== 'bus' || !l.from?.lat || l.dep == null) continue;
    if (l.dep > now + 90 * MIN || l.dep < now - 2 * MIN) break;
    done++;
    let list;
    try {
      list = await (asked.get(i) ?? near(l.from.lat, l.from.lon, 150));
    } catch {
      continue;
    }
    const { found, times, off: stopped } = liveTimes(list, l.short || l.name, now, l.route?.uid ? { routeUID: l.route.uid, dir: l.route.dir } : {});
    if (!found) continue;
    // Kept on the leg: a way to this stop made later (by bike instead of the
    // walk) catches its bus from them too (plan.mjs catchBus).
    legs[i] = { ...l, seen: times.map(t => ({ at: t.at, planned: Boolean(t.planned), last: Boolean(t.last) })) };
    const first = legs.findIndex(isRide);
    const before = legs.slice(0, i).reduce((a, x) => a + (x.dur || 0) * 1000, 0);
    // When you can be at the stop: now plus the walk (or ride) to it, else after the leg before.
    const ready = i === first ? Math.max(now, start ?? legs[0].dep ?? now) + before : (legs[i - 1]?.arr ?? l.dep) + 30_000;
    // A bus caught further on by bike (chase.mjs): that very bus seen, still
    // with room to be there before it (chaseHold), or no chase any more (`lost`).
    const hold = l.chase ? chaseHold(l) : 0;
    let bus = l.chase ? times.find(t => !t.planned && t.at >= ready + hold && t.at <= l.dep + 3 * MIN) : times.find(t => t.at >= ready - 30_000);
    if (l.chase && !bus) {
      lost = true;
      continue;
    }
    // None you can be there for, and the bus this ride was timed for is one
    // TDX sees coming sooner (its timetable's 17:30 due at 17:22): that one's
    // gone for you; the timetable's next run that isn't it.
    if (!bus && l.route?.uid) {
      const seen = times.filter(t => !t.planned).map(t => t.at);
      const x = seen.length ? await wayAt(l, { stops, schedule }).catch(() => null) : null;
      const was = x && seenAt(x.sched, x.w, x.i, seen, l.dep, now);
      const nx = was != null && was < ready - 30_000 ? nextCatchable(x.sched, x.w, x.i, seen, ready, now) : null;
      if (nx && !nx.live) bus = { at: nx.at, planned: true, last: false, sched: true };
    }
    if (!bus) {
      if (stopped) off = stopped === 3 ? W(`${l.short || l.name} 末班已過`, `${l.short || l.name}: last one gone`) : W(`${l.short || l.name} 今日未營運`, `${l.short || l.name}: not running today`);
      if (stopped === 4) dead = true;
      continue;
    }
    // (A run of the timetable, not a bus seen: re-timed, not live.)
    if (!bus.sched) legs[i].live = { at: bus.at, planned: Boolean(bus.planned), last: bus.last };
    // The buses after it, for the route's other times (moreBuses).
    // (Not waited for here: the planner waits for them all at once, beside the bikes.)
    if (i === first) legs[i].nextP = laterBuses(list, l, bus.at, { now, n: DAY_BUSES });
    const delta = bus.at - l.dep;
    if (Math.abs(delta) < 60_000) continue;
    changed = true;
    // This bus and what follows it move with it, up to the next train (which keeps its time).
    let k = i;
    for (; k < legs.length; k++) {
      if (k > i && RAIL.has(legs[k].mode)) break;
      legs[k] = { ...legs[k], dep: legs[k].dep + delta, arr: legs[k].arr + delta };
    }
    if (k < legs.length && legs[k - 1].arr + 60_000 > legs[k].dep) miss = W(`可能趕不上 ${legs[k].short || legs[k].name}`, `May miss ${legs[k].short || legs[k].name}`);
    // The way to the first bus: you leave so as to be there a minute before it.
    if (i === first) for (let a = 0; a < i; a++) legs[a] = { ...legs[a], dep: legs[a].dep + delta, arr: legs[a].arr + delta };
    // (Never set out in the past: the way to the first ride starts now. Only
    // that way: a second bus re-timed moved the first one too, its live 16:43
    // shown as 16:45, while the plan had set out a minute or two before.)
    if (legs[0].dep < now - 60_000) {
      const back = now - legs[0].dep;
      for (let a = 0; a < Math.min(i, first); a++) legs[a] = { ...legs[a], dep: legs[a].dep + back, arr: legs[a].arr + back };
    }
  }
  // A bus later today its operator says isn't running (a typhoon), or likely
  // not (none on the road in its city): the plan says so, unless that bus was seen.
  // (Anything else said about its buses, 改道, 減班: a note on the plan.)
  if (!off && (off = await stoppedOn(legs, now))) dead = true;
  const out = changed ? finish({ ...plan, legs }) : { ...plan, legs };
  out.live = legs.some(l => l.live);
  if (miss) out.miss = miss;
  if (off) out.off = off;
  if (dead) out.stopped = true;
  if (lost) out.lost = true;
  const said = legs.filter(x => x.mode === 'bus' && x.route?.uid).map(x => [x, routeStatus(x.route.uid, x.short || x.name, now, x.route.stopUID)]).find(([, st]) => st && st.effect !== 'off' && st.effect !== 'likely');
  if (said && !off) out.note = `${said[0].short || said[0].name} ${said[1].label}`;
  return out;
}

// A bus today on these legs its operator says isn't running (a typhoon), or
// likely not (none on the road in its city), and not seen live: '5801 今日停駛'.
// (Every plan is asked, not only the soon ones adjustPlan sees: the ranking drops them.)
// `wait` (ms): the notices not in by then, the ones known so far (the plans'
// first round: a slow read of 公路客運's notices held every plan up to 4 s;
// the second round, the one shown, waits for them).
export async function stoppedOn(legs, now = Date.now(), { wait = 0 } = {}) {
  // (Seen: the very bus boarded, a live estimate at its time; a later time copied from it is not.)
  const seen = x => x.live && !x.live.planned && Math.abs(x.live.at - x.dep) < 3 * MIN;
  const buses = legs.filter(x => x.mode === 'bus' && x.route?.uid && !seen(x) && tw(x.dep).date === tw(now).date);
  if (!buses.length) return '';
  const asked = ensureBus(buses.map(l => routeCity(l.route.uid))).catch(() => {});
  await (wait > 0 ? Promise.race([asked, new Promise(r => setTimeout(r, wait))]) : asked);
  for (const x of buses) {
    const st = stoppedNow(x.route.uid, x.short || x.name, now);
    if (st) return `${x.short || x.name} ${st.label}`;
  }
  return '';
}

// ---- A direct bus between two places ---------------------------------------------------------

const BUS_M_MIN = 350; // about 21 km/h, stops included roughly
const STOP_SEC = 20;

// How long a bus takes from stop i to stop j of a way by its timetable: the
// run you'd be on (`at`: when it's at stop i; the run there nearest then, on
// a day it runs), else the day's usual ride (the middle of its runs'); with no
// run listing both stops, the distance along its stops. Never the first run
// it lists: 7302's 05:34 has 示範高中 → 示範公司 in 7 minutes, and that stood for
// every hour (feedback). (A timetable's times between its
// ends can be far off: one run says 10 minutes, the bus took 23. liveRide first.)
export function rideTime(way, i, j, sched = null, at = null) {
  const timed = sched?.length ? (a, b) => timedRide(way, a, b, sched, at) : () => null;
  const own = timed(i, j);
  if (own != null) return own;
  // (Stops the timetable has no times at: their share, by distance, of its
  // whole run, never 21 km/h across a highway: 988's 40 minutes 板橋 to 新市站
  // had its stops past 台64線 at 00:40, feedback.)
  const n = way.stops.length - 1;
  const whole = i > 0 || j < n ? timed(0, n) : null;
  const all = whole != null ? along(way, 0, n) : 0;
  if (all > 0) return Math.round((whole * along(way, i, j)) / all);
  return Math.round(((along(way, i, j) * 1.15) / BUS_M_MIN) * 60 + (j - i - 1) * STOP_SEC);
}
// The meters from stop i to stop j, stop to stop.
function along(way, i, j) {
  let m = 0;
  for (let k = i; k < j; k++) {
    const [p, q] = [way.stops[k], way.stops[k + 1]];
    if (p.lat != null && q.lat != null) m += meters(p.lat, p.lon, q.lat, q.lon);
  }
  return m;
}
// A timetable's runs, each its stops' minutes of the day by uid (worked out
// once a timetable: a trip looks at every pair of stops near its ends).
const runsKept = new WeakMap();
function runsOf(sched) {
  if (!runsKept.has(sched)) {
    const min = s => {
      const v = String(s?.DepartureTime || s?.ArrivalTime || '');
      const c = v.indexOf(':');
      const [h, m] = [Number(v.slice(0, c)), Number(v.slice(c + 1, c + 3))];
      return c > 0 && Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
    };
    runsKept.set(sched, sched.flatMap(r => (r.Timetables || []).map(t => {
      const at = new Map();
      for (const s of t.StopTimes || []) if (!at.has(s.StopUID)) at.set(s.StopUID, min(s));
      return { dir: Number(r.Direction), t, at };
    })));
  }
  return runsKept.get(sched);
}
// The timetable's ride from stop i to stop j (its run nearest `at`, else the
// middle one), null when it has no run with times at both.
function timedRide(way, i, j, sched, at) {
  const a = way.stops[i].uid;
  const b = way.stops[j].uid;
  const d = at != null ? tw(at) : null;
  const runs = [];
  for (const r of runsOf(sched)) {
    if (r.dir !== way.dir) continue;
    const x = r.at.get(a);
    let y = r.at.get(b);
    // (Past midnight: on at 23:40, there at 00:20.)
    if (x != null && y != null && y < x - 12 * 60) y += 24 * 60;
    if (x == null || y == null || y <= x) continue;
    runs.push({ x, ride: (y - x) * 60, today: d ? runsOn(r.t, d.date, d.dow) : true });
  }
  if (runs.length) {
    if (d) {
      const day = runs.some(r => r.today) ? runs.filter(r => r.today) : runs;
      const near = day.reduce((p, r) => (Math.abs(r.x - d.min) < Math.abs(p.x - d.min) ? r : p));
      if (Math.abs(near.x - d.min) <= 45) return near.ride;
    }
    const rides = runs.map(r => r.ride).sort((p, q) => p - q);
    return rides[rides.length >> 1];
  }
  return null;
}


// How long a bus takes from stop i to stop j as TDX sees its buses now
// (`list`: the route's estimates, a row a stop: its next bus and when): a hop
// between two stops in a row that show the same bus is that bus's; the hops
// no bus spans now at the pace of those that are. null when under half the
// way is seen. TDX's estimates had an 7302 run from 示範高中 at 示範公司 23
// minutes on from the start and it was (its timetable: 10 minutes).
export function liveRide(list, w, i, j) {
  const by = new Map();
  for (const r of list || []) if (Number(r.Direction) === w.dir && !by.has(r.StopUID)) by.set(r.StopUID, r);
  let sec = 0;
  let seenM = 0;
  let gapM = 0;
  for (let k = i; k < j; k++) {
    const p = w.stops[k];
    const q = w.stops[k + 1];
    const m = p.lat != null && q.lat != null ? meters(p.lat, p.lon, q.lat, q.lon) : 0;
    const a = by.get(p.uid);
    const b = by.get(q.uid);
    const bus = a?.PlateNumb && a.PlateNumb !== '-1' && a.PlateNumb === b?.PlateNumb;
    if (bus && a.EstimateTime != null && b.EstimateTime != null && b.EstimateTime >= a.EstimateTime) {
      sec += b.EstimateTime - a.EstimateTime;
      seenM += m;
    } else gapM += m;
  }
  if (!seenM || seenM < gapM) return null;
  return Math.round((sec * (seenM + gapM)) / seenM);
}

// Where a direct bus is boarded and left: the pair of its stops (`on`, `off`:
// the uids near each end) quickest door to door, a minute on foot counted as
// a minute and a half (plan.mjs endCost). (Counted alike, a timetable's whole
// minutes put you off a stop early to walk further: 11 seconds "saved",
// feedback.) `ride`: { on, off }, the ends a YouBike may be ridden at.
// → { w, i, j, cost } | null.
export function bestStops(ways, on, off, a, b, sched = null, ride = {}) {
  let best = null;
  for (const w of ways) {
    // (The easiest ends first, so the rest are soon known not to be better.)
    const at = (uids, end) => w.stops.map((s, k) => (uids.has(s.uid) ? { k, s, end: end(s) } : null)).filter(Boolean).sort((x, y) => x.end - y.end);
    const js = at(off, s => endCost(s, b, ride.off));
    if (!js.length) continue;
    for (const { k: i, s: p, end: there } of at(on, s => endCost(a, s, ride.on)))
      for (const { k: j, s: q, end: onward } of js) {
        const ends = there + onward;
        if (best && ends >= best.cost) break;
        // (Nor by a bus at 90 km/h the straight way: its timetable needn't be read.)
        if (j <= i || (best && ends + meters(p.lat, p.lon, q.lat, q.lon) / 25 >= best.cost)) continue;
        const cost = rideTime(w, i, j, sched) + ends;
        if (!best || cost < best.cost) best = { w, i, j, cost };
      }
  }
  return best;
}

// Ridden to, a stop is only as good as the bus you're there for: of the way's
// stops you could ride to (`on`), the one whose first bus you can make gets
// you to stop j soonest, the shorter ride of two for the same bus (a stop a
// little further on that cost less by its ride alone was a bus an hour later).
// `x`: bestStops'. → x, its `i` that stop (as it was with no timetable).
export function rideStop(x, on, a, at, sched) {
  let best = null;
  for (let i = 0; i < x.j; i++) {
    const s = x.w.stops[i];
    if (!on.has(s.uid)) continue;
    const way = bikeWaySec(a, s, true) + 60;
    const dep = departuresAt(sched, x.w, i, at + way * 1000, 1)[0];
    if (dep == null) continue;
    const cost = (dep - at) / 1000 + rideTime(x.w, i, x.j, sched, dep) + way;
    if (!best || cost < best.cost) best = { i, cost };
  }
  return best ? { ...x, i: best.i } : x;
}

// The buses from around a to around b with no change, leaving after `at`: up
// to `n` lines, soonest there first. Live times when the bus is due within 90
// minutes, else the timetable's.
//
// How you get to the stop is part of the question, never put in after it: a
// line's stops are looked for as far as you'd walk (`fromM`, `toM`) and, with
// `ride` ({ on, off }: the ends a YouBike may be ridden at), as far as you'd
// ride (BIKE_REACH_M), and its bus is the first you can be at the stop for
// that way. (Looked for within a walk only, with a ride put in after, a line
// whose stop is 10 minutes off by bike wasn't in the list at all, came in 100 m
// nearer, and even then as the bus after the one you'd catch by riding;
// feedback, 12-30.) So a line comes as up to two plans, on foot and ridden;
// the ridden ends are placeholders until the stations are known (withBikes:
// none there, no plan), and the ranking picks.
export async function busLink(a, b, at = Date.now(), { fromM = 450, toM = 700, n = 2, routes = 6, now = Date.now(), ride = {}, trace = null } = {}) {
  const whole = meters(a.lat, a.lon, b.lat, b.lon);
  if (whole < 800) return [];
  // (Never ridden to a stop more than half the way there: then ride it all.)
  const reach = (on, m) => (on ? Math.max(m, Math.min(BIKE_REACH_M, whole / 2)) : m);
  const [onM, offM] = [reach(ride.on, fromM), reach(ride.off, toM)];
  const [boards, alights] = await Promise.all([[a, onM], [b, offM]].map(([p, m]) => stationsAround(p.lat, p.lon, m).then(list => list.map(s => ({ ...s, m: meters(p.lat, p.lon, s.lat, s.lon) })).filter(s => s.m <= m))));
  if (!boards.length || !alights.length) return [];
  // Each line's stops near an end: uid → how far.
  const linesOf = list => {
    const by = new Map();
    for (const s of list) for (const x of s.stops) {
      if (!by.has(x.routeUID)) by.set(x.routeUID, { route: x.route, uid: x.routeUID, stops: new Map() });
      by.get(x.routeUID).stops.set(x.stopUID, s.m);
    }
    return by;
  };
  const [from, there] = [linesOf(boards), linesOf(alights)];
  const cands = [...from.values()].filter(c => there.has(c.uid));
  // What was found, for the 除錯紀錄: the lines near each end, and those at both.
  if (trace) Object.assign(trace, { near: [...from.values()].map(c => c.route), there: [...there.values()].map(c => c.route), both: cands.map(c => c.route), kept: [], why: [] });
  if (!cands.length) return [];
  const within = (stops, m) => new Set([...stops].filter(([, d]) => d <= m).map(([uid]) => uid));
  // Each line's stops for it, on foot and ridden, and when you'd be there by
  // its timetable (the packs', on the phone): the likeliest lines are the ones
  // whose live times are asked, whatever order their stops come in.
  const lines = (await Promise.all(cands.map(async c => {
    const route = { uid: c.uid, name: c.route, city: routeCity(c.uid) };
    const [ways, sched] = await Promise.all([routeStops(route, a).catch(() => null), routeSchedule(route, a).catch(() => [])]);
    if (!ways) return void trace?.why.push(`${c.route}: no stops`);
    // (Off within a walk of the place where the line has such a stop, else ridden on from one.)
    const pair = (on, off) => bestStops(ways, within(c.stops, on ? onM : fromM), within(there.get(c.uid).stops, off ? offM : toM), a, b, sched, { on, off });
    const stops = on => pair(on, false) || (ride.off ? pair(on, true) : null);
    const foot = stops(false);
    // (A line with a stop you'd walk to is ridden to that same stop: one further
    // on is chase.mjs's, with its own room to be there before the bus, or alight.mjs's.)
    const far = ride.on && !foot && stops(true);
    const wheels = ride.on ? foot || (far && rideStop(far, within(c.stops, onM), a, at, sched)) : null;
    const picks = [];
    if (foot) picks.push({ ...foot, bike: false });
    if (wheels && meters(a.lat, a.lon, wheels.w.stops[wheels.i].lat, wheels.w.stops[wheels.i].lon) > 600) picks.push({ ...wheels, bike: true });
    if (!picks.length) return void trace?.why.push(`${c.route}: not this way round`);
    for (const p of picks) {
      const bs = p.w.stops[p.i];
      p.walk = walkLeg(a, bs, at);
      // (Ridden: the first bus it could be, a minute before it, if there's a station at each end. The
      // stations decide, withStations: one it can't be is gone, and the next ones are there, moreBuses.)
      p.way = p.bike ? bikeWaySec(a, bs, true) + 60 : p.walk.dur;
      p.ready = at + p.way * 1000;
      const next = departuresAt(sched, p.w, p.i, p.ready - 30_000, 1)[0];
      // (No run of its timetable: after the lines with one, it may still be seen on the road.)
      p.rough = (next ?? p.ready + 90 * MIN) + p.cost * 1000;
    }
    const w = foot && foot.w.stops[foot.j];
    return { route, sched, picks, far: !foot || meters(w.lat, w.lon, b.lat, b.lon) > toM, rough: Math.min(...picks.map(p => p.rough)) };
  }))).filter(Boolean).sort((x, y) => x.rough - y.rough);
  // (The lines only a ride gets you to or on from are counted apart, half as
  // many: they never push out one that stops where you are.)
  const some = (list, k) => [...list.filter(x => !x.far).slice(0, k), ...list.filter(x => x.far).slice(0, Math.ceil(k / 2))];
  const asked = some(lines, routes);
  for (const x of lines) if (!asked.includes(x)) trace?.why.push(`${x.route.name}: enough others sooner`);
  // The buses due at the stops you'd board (from the packs: those stops, one ask; else around you).
  // (Each city's on its own: one city's feed slow or down never holds, or
  // takes away, another's live times. A bus 2 minutes off was left out of the
  // list, and there on the next search, Jay 12-29.)
  const scopes = new Map(boards.flatMap(s => s.stops).filter(x => x.scope).map(x => [x.routeUID, x.scope]));
  const soon = at - now < 90 * MIN;
  const byCity = new Map();
  if (soon) for (const x of asked) {
    const scope = scopes.get(x.route.uid) || '';
    if (!byCity.has(scope)) byCity.set(scope, new Set());
    for (const p of x.picks) byCity.get(scope).add(p.w.stops[p.i].uid);
  }
  for (const [scope, uids] of byCity) byCity.set(scope, (scope ? etaStops([...uids].map(uid => ({ uid, scope }))) : etaNear(a.lat, a.lon, fromM)).catch(() => []));
  const out = [];
  // Each line looked at side by side (its buses on the road now, for how long the ride takes: soon ones only).
  await Promise.all(asked.map(async ({ route, sched, picks, far }) => {
    const [onRoad, live] = await Promise.all([soon ? busEtaMended(route.city, { route: route.uid }).then(x => x.rows, () => []) : [], byCity.get(scopes.get(route.uid) || '') || []]);
    const plans = [];
    for (const { w, i, j, bike, walk, way, ready } of picks) {
      const bs = w.stops[i];
      const as = w.stops[j];
      // When the bus comes: TDX's estimate, else today's timetable at that stop.
      let dep = null;
      let isLive = false;
      const lt = liveTimes(live, route.name, now, { dir: w.dir, routeUID: route.uid });
      // Not running today (TDX's 今日未營運, or its operator's notice): never its timetable instead.
      if (lt.off === 4 || (!lt.times.length && stoppedNow(route.uid, route.name, now))) return void trace?.why.push(`${route.name}: not running today`);
      // (A bus 'coming' the timetable has nowhere near: resting with its tracker on.)
      const times = lt.times.filter(x => liveTrusted(sched, w, i, x.at));
      const t = times.find(x => x.at >= ready - 30_000);
      if (t) {
        dep = t.at;
        isLive = !t.planned;
      } else if (sched.length) {
        // (Never the run a bus already seen is, gone before you're there.)
        const seen = times.filter(x => !x.planned).map(x => x.at);
        dep = (seen.length ? nextCatchable(sched, w, i, seen, ready, now)?.at : departuresAt(sched, w, i, ready - 30_000, 1)[0]) ?? null;
      }
      if (dep == null || dep - ready > 75 * MIN) {
        trace?.why.push(`${route.name}: ${dep == null ? 'no bus now' : 'next in over 75 min'}`);
        continue;
      }
      // TDX's buses on the road first, its timetable's run else.
      const dur = (dep - now < 90 * MIN && liveRide(onRoad, w, i, j)) || rideTime(w, i, j, sched, dep);
      // (`seen`: every time TDX gave there, live or 預計; the rest are the timetable's, moreBuses. The
      // way there made anew with its real stations catches its bus from them too, catchBus.)
      const bus = { mode: 'bus', name: route.name, short: route.name, headsign: w.headsign, from: { name: bs.name, lat: bs.lat, lon: bs.lon }, to: { name: as.name, lat: as.lat, lon: as.lon }, dep, arr: dep + dur * 1000, dur, stops: j - i, dist: Math.round(meters(bs.lat, bs.lon, as.lat, as.lon) * 1.3), agency: '', route: { uid: route.uid, city: route.city, dir: w.dir, stopUID: bs.uid }, seen: times.map(x => ({ at: x.at, planned: Boolean(x.planned), last: Boolean(x.last) })), ...(isLive ? { live: { at: dep } } : {}) };
      // The buses after it (its card's times): TDX's, else the timetable's, else its headway.
      const later = times.filter(x => x.at > dep + MIN).map(x => x.at);
      for (const x of departuresAt(sched, w, i, dep + MIN, 4)) if (later.length < 3 && !later.some(y => Math.abs(x - y) < 3 * MIN)) later.push(x);
      bus.next = later.sort((x, y) => x - y).slice(0, 3);
      const legs = [];
      if (bike) legs.push(placeholder(a, bus.from, dep - way * 1000, dep - MIN, 'arr'));
      else if (walk.dist > 20) legs.push({ ...walk, dep: dep - MIN - walk.dur * 1000, arr: dep - MIN });
      legs.push(bus);
      const off = meters(as.lat, as.lon, b.lat, b.lon);
      if (off > toM) legs.push(placeholder(bus.to, b, bus.arr, bus.arr + bikeWaySec(as, b) * 1000, 'dep'));
      else {
        const w2 = walkLeg(as, b, bus.arr);
        if (w2.dist > 20) legs.push(w2);
      }
      plans.push(finish({ src: 'bus', legs, live: isLive }));
    }
    if (!plans.length) return;
    out.push({ plans, far, arr: Math.min(...plans.map(p => p.arr)) });
    trace?.kept.push(route.name);
  }));
  return some(out.sort((x, y) => x.arr - y.arr), n).flatMap(x => x.plans);
}
