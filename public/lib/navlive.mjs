// Where the bus or train is, for navigation: coming to your stop (how many
// stops away, which it's at now), and once you're on it, the stops still to
// go and when it's at each. Worked out from what TDX already says: a route's
// estimates at every stop (a bus), the trains' live board and the day's
// timetable (a train). No positions of vehicles needed.

import { meters } from './util.mjs';

// The bus coming to stop i, from the route's estimates at its stops (StopUID
// → { sec, status }): walking back from yours, the estimates fall towards
// the bus; the first stop where they rise again (the bus after it) is
// behind it. → { k (the stop it comes to next), away (stops from yours),
// sec (to yours), in (to stop k), far (further back than we look) } or null.
export function busWhere(stops, i, eta, max = 12) {
  const v = eta?.get(stops[i]?.uid);
  // (A stopped feed says nothing of where the bus is now: bus.mjs etaOf stale.)
  if (!v || v.status !== 0 || v.sec == null || v.stale) return null;
  let k = i;
  let cur = v.sec;
  for (let j = i - 1; j >= 0; j--) {
    const x = eta.get(stops[j].uid);
    if (!x || x.status !== 0 || x.sec == null || x.sec > cur + 20) break;
    cur = x.sec;
    k = j;
    if (i - k >= max) return { k, away: i - k, sec: v.sec, in: cur, far: true };
  }
  return { k, away: i - k, sec: v.sec, in: cur, far: false };
}

// The train coming to stop i, from its row on the live board ({ st, status:
// 0 arriving, 1 at the station, 2 left it }). → { k, away, at (standing at
// stop k), far } or null (not on the board yet, or gone past you).
export function trainWhere(stops, i, live) {
  if (!live) return null;
  const at = stops.findIndex(s => s.id === live.st);
  if (at < 0 || at > i) return null;
  const k = live.status === 2 ? at + 1 : at;
  if (k > i) return null;
  return { k, away: i - k, at: live.status === 1, far: false };
}

// On board: the stop you're coming to next, between the one you got on at
// (i) and yours (j), from where you are: the nearest, or the one after it
// once you're past it (or stopped at it). (Navigation keeps to the ride's
// way as you go: rideOn.)
export function nextStop(stops, i, j, pos) {
  if (!pos) return i + 1 <= j ? i + 1 : j;
  const d = s => meters(pos.lat, pos.lon, s.lat, s.lon);
  let h = i;
  for (let k = i; k <= j; k++) if (d(stops[k]) < d(stops[h])) h = k;
  if (h < j && (d(stops[h]) < 40 || d(stops[h + 1]) < meters(stops[h].lat, stops[h].lon, stops[h + 1].lat, stops[h + 1].lon))) h++;
  return Math.max(h, Math.min(i + 1, j));
}
// Where along a ride you are (`rs`: { stops, i, j }; alongRoute's { d, off }):
// near where it last had you (`rs.d`, at `rs.seen`), at most a fast bus's
// way on since (35 m/s, 400 m at least) and a little back, the stretch
// nearest a bus's usual way on (5 m/s) first; not known yet, anywhere after
// where you got on. A route that comes back past itself (out
// one street, back on its pair across the way, a loop round a station) has
// its way back near you on the way out: one rough fix there had the trip off
// at your stop while still going out, or back at the stops passed (feedback:
// the route jumping back near the last stop).
export function rideAlong(rs, pos, now = Date.now()) {
  rs.cum ||= routeCum(rs.stops);
  const from = Math.max(0, rs.i - 1);
  if (rs.d == null) return alongRoute(rs.stops, pos, rs.cum, from);
  // (Not found on it since then, the phone asleep or its ride's stops read again: as far on as a
  // bus gets in all that time, or anywhere ahead. Jay 12-29: opened again half way, the search went
  // 400 m on from where it had been, the line bent back there, and the next stop stood still all ride.)
  if (rs.seen == null) return alongRoute(rs.stops, pos, rs.cum, from, [rs.d - 150, Infinity], rs.d);
  const gap = Math.max(0, now - rs.seen) / 1000;
  return alongRoute(rs.stops, pos, rs.cum, from, [rs.d - 150, rs.d + Math.max(400, 35 * gap)], rs.d + 5 * gap);
}
// The stop you're coming to on a ride, kept on it as you go: where along
// it you are (rideAlong; never back), then the first stop still ahead (40 m
// and more on: stopped at one, it's the next). `had`: the one the trip said
// when the ride's stops were read again.
const ON_LINE_M = 300;
export function rideOn(rs, pos, now = Date.now(), had = null) {
  rs.cum ||= routeCum(rs.stops);
  if (rs.d == null && had != null) rs.d = rs.cum[Math.max(rs.i, had - 1)];
  if (pos) {
    const a = rideAlong(rs, pos, now);
    // (Only a fix by the line counts as seen there: a stretch it's far from is the wrong one.)
    if (a && (rs.d == null || a.off < ON_LINE_M)) {
      rs.d = Math.max(rs.d ?? -Infinity, a.d);
      rs.seen = now;
    }
  }
  if (rs.d == null) return nextStop(rs.stops, rs.i, rs.j, null);
  for (let k = rs.i + 1; k <= rs.j; k++) if (rs.cum[k] > rs.d + 40) return k;
  return rs.j;
}

// When the bus you're on is at each stop ahead, from the estimates: only
// while they rise stop by stop (a fall is the bus after yours).
export function busAhead(stops, from, j, eta, now = Date.now()) {
  const out = new Map();
  let last = -1;
  for (let k = from; k <= j; k++) {
    const x = eta?.get(stops[k].uid);
    if (!x || x.status !== 0 || x.sec == null || x.sec + 20 < last) break;
    last = x.sec;
    out.set(k, now + x.sec * 1000);
  }
  return out;
}

// How far the bus on the map (pickBus's) still is from stop i, metres along
// its stops: null when its fix is over a minute old, off its way, or it's
// past the stop (the one after it is yours).
const GAP_FRESH = 60_000;
export function busGap(bus, stops, i, now = Date.now()) {
  if (bus?.lat == null || now - bus.at > GAP_FRESH || !stops?.[i]) return null;
  const cum = routeCum(stops);
  const a = alongRoute(stops, bus, cum, 0, [cum[Math.max(0, bus.idx - 1)], cum[Math.min(stops.length - 1, bus.idx + 1)]]);
  if (!a || a.off > 250) return null;
  const m = cum[i] - a.d;
  // (Never nearer than it is as the crow flies: a road that goes by the stop and
  // loops back put the bus at it, 進站了, 200 m away.)
  return m < -60 ? null : Math.round(Math.max(0, m, meters(bus.lat, bus.lon, stops[i].lat, stops[i].lon)));
}
// The bus you wait for as it comes to your stop, by what's known, never a
// clock: 'here' (its GPS at the stop, or the city says 進站中), 'due' (a minute
// or less by its estimate), null (further off). `sec`: to your stop by the
// estimate; `gap`: busGap's; `said`: the city's 進站中.
const AT_STOP_M = 80;
export function busComing(sec, gap = null, said = false) {
  if (sec == null || sec > 180) return null;
  if (said || (gap != null && gap <= AT_STOP_M)) return 'here';
  return sec <= 60 && (sec > -60 || gap != null) ? 'due' : null;
}

// The stop of a list nearest a point (from index `after` on), within `max` metres.
export function nearestStop(stops, pt, after = 0, max = 400) {
  let best = -1;
  let bd = max;
  for (let k = after; k < stops.length; k++) {
    const d = meters(pt.lat, pt.lon, stops[k].lat, stops[k].lon);
    if (d < bd) [best, bd] = [k, d];
  }
  return best;
}

// A countdown as it's read off a station's sign: 4:05 under ten minutes, else minutes.
export function countText(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${Math.round(s / 60)}`;
}

// A train with no live board (高鐵): where its timetable has it. → as trainWhere.
export function trainByTime(stops, i, now = Date.now()) {
  const k = stops.findIndex(s => (s.dep ?? s.at) > now);
  if (k < 0 || k > i) return null;
  return { k, away: i - k, at: stops[k].at <= now, far: false, planned: true };
}

// A train leg without its number (a planner that gives only the line, as
// TDX's 月港-楓林): the day's train of its kind that leaves a station by
// where you board within 3 minutes of the time given and stops later by
// where you get off; the nearest in time. → { no, type (區間, 自強…), code }, or null.
export function trainFor(trips, stations, l, slack = 3 * 60_000) {
  const near = (pt, m = 800) => new Set(stations.filter(s => s.sys === l.mode && s.lat != null && meters(pt.lat, pt.lon, s.lat, s.lon) < m).map(s => s.key));
  const from = near(l.from);
  const to = near(l.to);
  let best = null;
  for (const t of trips) {
    if (t.sys !== l.mode) continue;
    const a = t.stops.findIndex(s => from.has(s.st));
    if (a < 0 || !t.stops.slice(a + 1).some(s => to.has(s.st))) continue;
    const d = Math.abs(t.stops[a].dep - l.dep);
    if (d <= slack && (!best || d < best.d)) best = { t, d };
  }
  return best ? { no: String(best.t.no), type: best.t.type || '', code: best.t.code ?? '' } : null;
}

// ---- On board, from where the phone has been: the ride's own pace ----
// The phone is on the bus or train, so where it's been seen is where the
// ride has been: how far along its stops it is now, and how fast it has come
// over the last few minutes (stops and lights included), says when it'll be
// at each stop ahead, with nothing from TDX. A second source beside TDX's
// estimates: theirs where they have one (they know the traffic ahead), this
// for every stop they don't (a line's last stop, 高鐵, a gap in the feed).

// Metres from the first stop to each stop, along the line through them.
export function routeCum(stops) {
  const cum = [0];
  for (let k = 1; k < stops.length; k++) cum.push(cum[k - 1] + meters(stops[k - 1].lat, stops[k - 1].lon, stops[k].lat, stops[k].lon));
  return cum;
}
// How far along the stops a point is (metres from the first, on the nearest
// stretch between two stops, from stop `from` on; `range`: only between
// those metres along; `near`: a stretch further from those metres along
// counts as a tenth of that further off), and how far off that line.
export function alongRoute(stops, pt, cum = routeCum(stops), from = 0, range = null, near = null) {
  const cos = Math.cos((pt.lat * Math.PI) / 180);
  const xy = s => [(s.lon - pt.lon) * 111_320 * cos, (s.lat - pt.lat) * 110_540];
  let best = null;
  for (let k = Math.max(0, from); k + 1 < stops.length; k++) {
    const seg = cum[k + 1] - cum[k];
    let [t0, t1] = [0, 1];
    if (range) {
      if (cum[k + 1] < range[0] || cum[k] > range[1]) continue;
      if (seg > 0) [t0, t1] = [Math.max(0, (range[0] - cum[k]) / seg), Math.min(1, (range[1] - cum[k]) / seg)];
    }
    const [ax, ay] = xy(stops[k]);
    const [bx, by] = xy(stops[k + 1]);
    const [dx, dy] = [bx - ax, by - ay];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(t0, Math.min(t1, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    const d = cum[k] + t * (cum[k + 1] - cum[k]);
    const score = off + (near != null ? Math.abs(d - near) / 10 : 0);
    if (!best || score < best.score) best = { d, off, score };
  }
  return best && { d: best.d, off: best.off };
}
// The point `d` metres along a way (its points and routeCum's distances).
export function pointAlong(pts, cum, d) {
  if (!pts?.length) return null;
  if (d <= 0) return { lat: pts[0].lat, lon: pts[0].lon };
  for (let k = 0; k + 1 < pts.length; k++) {
    if (d > cum[k + 1]) continue;
    const f = cum[k + 1] > cum[k] ? (d - cum[k]) / (cum[k + 1] - cum[k]) : 0;
    return { lat: pts[k].lat + (pts[k + 1].lat - pts[k].lat) * f, lon: pts[k].lon + (pts[k + 1].lon - pts[k].lon) * f };
  }
  return { lat: pts.at(-1).lat, lon: pts.at(-1).lon };
}
// How far off a ride you are, in metres: from the line through its stops
// and from its way on the map (its road; `way`, points), whichever is
// nearer. The straight lines between stops cut a loop's corners (the
// 晨光7號支 round 高鐵月港站: on board, on its road, 250 m and more from
// them; the rider was asked if they'd got off).
export function offRide(stops, pt, cum, from = 0, way = null) {
  const a = alongRoute(stops, pt, cum, from);
  const w = way?.length > 2 ? alongRoute(way, pt) : null;
  return Math.min(a?.off ?? Infinity, w?.off ?? Infinity);
}
// The pace over the last few minutes of `track` ([{ d, t }], oldest first):
// metres a second, once there's a minute and 100 m of it; a stretch stood
// still counts (it's part of the ride), backwards doesn't (a bad fix).
export function ridePace(track, now = Date.now(), window = 5 * 60_000) {
  const xs = track.filter(x => x.t >= now - window);
  if (xs.length < 2) return null;
  const [a, b] = [xs[0], xs.at(-1)];
  const dt = (b.t - a.t) / 1000;
  const dd = b.d - a.d;
  if (dt < 60 || dd < 100) return null;
  return Math.min(25, Math.max(1.5, dd / dt));
}
// When you'll be at each stop from `from` to `to`, at that pace from `d` (now).
export function aheadByPace(cum, from, to, d, pace, now = Date.now()) {
  const out = new Map();
  if (!pace) return out;
  for (let k = from; k <= to; k++) out.set(k, now + (Math.max(0, cum[k] - d) / pace) * 1000);
  return out;
}

// The bus you're waiting for, on the map (feedback: "bus live location
// during a trip … where the bus is at right now"): of the route's GPS fixes
// (TDX RealTimeByFrequency rows), those of this way (`dir`) a few minutes
// fresh and on its stops (within 600 m of one), behind your stop (`i`); the
// one the estimates say is coming (`k`, the stop it comes to next: busWhere),
// else the nearest behind you. → { lat, lon, plate, at, idx (the stop it's
// nearest), away (stops from yours) } or null.
export function pickBus(rows, dir, stops, i, k = null, now = Date.now()) {
  const out = [];
  for (const b of rows || []) {
    if (dir != null && (Number(b.Direction) || 0) !== Number(dir)) continue;
    const lat = Number(b.BusPosition?.PositionLat);
    const lon = Number(b.BusPosition?.PositionLon);
    const at = Date.parse(b.GPSTime || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(now - at < 3 * 60_000)) continue;
    let idx = -1;
    let best = Infinity;
    for (let j = 0; j <= i && j < stops.length; j++) {
      const s = stops[j];
      if (s?.lat == null) continue;
      const m = meters(lat, lon, s.lat, s.lon);
      if (m < best) (best = m), (idx = j);
    }
    if (idx < 0 || best > 600) continue;
    out.push({ lat, lon, plate: b.PlateNumb && b.PlateNumb !== '-1' ? String(b.PlateNumb) : '', at, idx, away: i - idx });
  }
  if (!out.length) return null;
  const by = k != null ? (a, b) => Math.abs(a.idx - (k - 1)) - Math.abs(b.idx - (k - 1)) || b.idx - a.idx : (a, b) => b.idx - a.idx;
  return out.sort(by)[0];
}
