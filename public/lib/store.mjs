// What Orbit Transit keeps on the Orbit Pass (`t1:` + JSON, at most
// 200,000 characters, the Worker's eco.js cap): the bus groups (pinned stops and lines), the pinned
// places, saved trips (a place to a place, maybe at a time, maybe every
// weekday: 常用行程), pinned trains (a connection, or one train), recent
// trips and train searches, the map's layers and the ways of moving the
// planner may use. The newer copy (by `t`) wins; this device keeps one too,
// so it opens at once.

import { uid, pinSig, TAIWAN_BOX, tw, twAt } from './util.mjs';

import { W } from '#kit/lang.mjs';
export const MAX_GROUPS = 12;
export const MAX_ITEMS = 16;
export const MAX_PLACES = 20;
export const MAX_SAVED = 20;
export const MAX_PINS = 24;
// The ways of moving the planner may use (交通 → 偏好).
export const MODES = { bus: W('公車', 'Bus'), tra: W('台鐵', 'TRA'), hsr: W('高鐵', 'HSR'), metro: W('捷運・輕軌', 'Metro'), bike: 'YouBike' };
export const DAYS = '日一二三四五六';
export const LAYERS = { bike: 'YouBike', bus: W('公車站', 'Bus stops'), rail: W('火車・高鐵', 'Trains'), metro: W('捷運', 'Metro') };
// A place's glyph: the name of one of ui.mjs's icons (drawn by look.mjs's placeTile).
export const PLACE_ICONS = { home: 'home', work: 'work', school: 'school', pin: 'pin', star: 'star' };
// What each icon is called (a screen reader's word for its chip).
const ICON_NAMES = { home: ['家', 'Home'], work: ['公司', 'Work'], school: ['學校', 'School'], pin: ['地點', 'Place'], star: ['最愛', 'Favourite'] };
export const iconName = k => W(...(ICON_NAMES[k] || ICON_NAMES.pin));

export const emptyData = () => ({
  v: 1,
  groups: [{ id: 'g' + uid(), name: W('常用', 'Favorites'), items: [] }],
  places: [],
  trips: [],
  trains: [],
  layers: { bike: true, bus: true, rail: true, metro: true },
  saved: [],
  pins: [],
  prefs: defaultPrefs(),
  t: 0
});
// `maps`: the app a walk or a ride is handed to (google, apple). `ebike`: 偏好電輔車.
const defaultPrefs = () => ({ modes: Object.fromEntries(Object.keys(MODES).map(k => [k, true])), bike30: false, ebike: false, tpass: '', maps: 'google' });

const str = (v, n = 60) => (typeof v === 'string' ? v.slice(0, n) : '');
const coord = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e6) / 1e6 : null);

export function cleanItem(x) {
  if (!x || typeof x !== 'object' || !x.routeUID || !x.stopUID) return null;
  return {
    id: str(x.id, 20) || 'i' + uid(),
    city: str(x.city, 24),
    routeUID: str(x.routeUID, 40),
    route: str(x.route, 30),
    dir: [0, 1, 2, 10, 255].includes(Number(x.dir)) ? Number(x.dir) : 0,
    stopUID: str(x.stopUID, 40),
    stop: str(x.stop, 40),
    headsign: str(x.headsign, 40),
    ...(coord(x.lat) != null && coord(x.lon) != null ? { lat: coord(x.lat), lon: coord(x.lon) } : {}),
    // A ride: where you get off, how many stops, and the same ride back
    // (the other way, on at where you got off), found when it was pinned.
    ...(cleanStop(x.off) ? { off: cleanStop(x.off), n: Math.max(1, Math.min(200, Number(x.n) || 1)) } : {}),
    ...(x.back && cleanStop(x.back) && cleanStop(x.back.off) ? { back: { ...cleanStop(x.back), dir: [0, 1, 2, 10, 255].includes(Number(x.back.dir)) ? Number(x.back.dir) : 1, headsign: str(x.back.headsign, 40), off: cleanStop(x.back.off) } } : {})
  };
}
// A ride followed: route `r`'s way `w`, on at `on`, off at `off` (null: just the stop), and the way back:
// the other direction, on where you got off, off where you got on.
export function rideItem(r, ways, w, on, off = null) {
  const pt = s => ({ stopUID: s.uid, stop: s.name, lat: s.lat, lon: s.lon });
  let back = null;
  for (const o of off ? ways.filter(x => x.dir !== w.dir) : []) {
    const b = o.stops.findIndex(x => x.name === off.name);
    const f = o.stops.findIndex((x, i) => i > b && x.name === on.name);
    if (b < 0 || f <= b) continue;
    back = { ...pt(o.stops[b]), dir: o.dir, headsign: o.headsign, off: pt(o.stops[f]) };
    break;
  }
  return cleanItem({ id: 'i' + uid(), city: r.city, routeUID: r.uid, route: r.name, dir: w.dir, ...pt(on), headsign: w.headsign, ...(off ? { off: pt(off), n: w.stops.indexOf(off) - w.stops.indexOf(on), back } : {}) });
}
// A stop of a ride: { stopUID, stop, lat, lon }.
function cleanStop(x) {
  if (!x || typeof x !== 'object' || !x.stopUID) return null;
  return { stopUID: str(x.stopUID, 40), stop: str(x.stop, 40), ...(coord(x.lat) != null && coord(x.lon) != null ? { lat: coord(x.lat), lon: coord(x.lon) } : {}) };
}
// (The map's box, not inTaiwan: a place saved near its edge is never dropped.)
const inBox = (lat, lon) => lat >= TAIWAN_BOX.s && lat <= TAIWAN_BOX.n && lon >= TAIWAN_BOX.w && lon <= TAIWAN_BOX.e;
// A place pinned: at the end of your order, a 家 at its front (moved from there in 地點's 編輯).
export const withPlace = (places, p) => (p.icon === 'home' ? [p, ...places] : [...places, p]);

export function cleanPlace(p) {
  const lat = coord(p?.lat);
  const lon = coord(p?.lon);
  if (!p || lat == null || lon == null || !inBox(lat, lon)) return null;
  return { id: str(p.id, 20) || 'p' + uid(), name: str(p.name, 30) || W('我的地點', 'My place'), icon: PLACE_ICONS[p.icon] ? p.icon : 'pin', lat, lon, address: str(p.address, 80), ...gidOf(p) };
}
// A place's id at Google (for Google Maps' own navigation to the place
// itself), when it's one of Google's.
const gidOf = p => (typeof p?.gid === 'string' && /^[A-Za-z0-9_-]{20,300}$/.test(p.gid) ? { gid: p.gid } : {});
// A trip's end: { name, lat, lon, gid? } (null: wherever you are then).
export function cleanEnd(p) {
  const lat = coord(p?.lat);
  const lon = coord(p?.lon);
  if (!p || lat == null || lon == null || !inBox(lat, lon)) return null;
  return { name: str(p.name, 30) || W('地點', 'Place'), lat, lon, ...gidOf(p) };
}
const hhmm = v => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
// A saved trip: { id, name, from (null: 目前位置), to, time ('HH:MM' or ''),
// by ('depart' | 'arrive'), days ([0–6], empty: not recurring), back (the
// time home, for a recurring trip; '' none), date ('YYYY-MM-DD': a one-time
// trip on that day only, gone once the day is over; '' none) }.
export function cleanSaved(x) {
  const to = cleanEnd(x?.to);
  if (!to) return null;
  return {
    id: str(x.id, 20) || 's' + uid(),
    name: str(x.name, 24),
    from: x.from ? cleanEnd(x.from) : null,
    to,
    time: hhmm(x.time),
    by: x.by === 'arrive' ? 'arrive' : 'depart',
    days: [...new Set((Array.isArray(x.days) ? x.days : []).map(Number).filter(d => d >= 0 && d <= 6))].sort(),
    // (Recurring or on one day, never both.)
    date: typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && !(Array.isArray(x.days) && x.days.length) ? x.date : '',
    back: hhmm(x.back),
    // Days whose times differ (星期五 earlier home): [{ days, time, back }], each a day only once.
    alt: cleanAlt(x.alt),
    // Recommendations pinned on it (their rides: pickSig in plan.mjs, read by today's rule), shown first.
    picks: [...new Set((Array.isArray(x.picks) ? x.picks : []).filter(k => typeof k === 'string' && k.length <= 300).map(pinSig))].slice(0, 6)
  };
}
function cleanAlt(list) {
  const used = new Set();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    const days = [...new Set((Array.isArray(a?.days) ? a.days : []).map(Number).filter(d => d >= 0 && d <= 6 && !used.has(d)))].sort();
    const x = { days, time: hhmm(a?.time), back: hhmm(a?.back) };
    if (!days.length || !(x.time || x.back) || out.length >= 4) continue;
    days.forEach(d => used.add(d));
    out.push(x);
  }
  return out;
}
// A one-time trip whose day is over, or whose last time that day is 20
// minutes gone (gone out: the trip's under way or missed, not to be planned
// again from where it set out; feedback: a 普悠瑪 pinned as a one-time trip,
// 交通 kept it and offered other trains from where it set out): let go.
export const ONE_TIME_GRACE = 20 * 60_000;
export const tripOver = (t, now = Date.now()) => {
  if (!t?.date) return false;
  const day = tw(now).date;
  if (t.date !== day) return t.date < day;
  const last = [t.time, t.back].filter(Boolean).sort().at(-1);
  return Boolean(last) && twAt(t.date, last) < now - ONE_TIME_GRACE;
};
// A saved trip's times on a day of the week: that day's own, else the usual.
export function slotOf(t, dow) {
  const a = t.alt?.find(x => x.days.includes(dow));
  return a ? { time: a.time || t.time, back: a.back || t.back } : { time: t.time, back: t.back };
}

// A pinned train: a connection (from → to, every train), or one train by its number.
export function cleanPin(x) {
  if (!x || typeof x !== 'object') return null;
  const from = cleanStation(x.from);
  const to = cleanStation(x.to);
  if (!from || !to) return null;
  if (x.kind === 'train') return { id: str(x.id, 20) || 'n' + uid(), kind: 'train', from, to };
  if (x.kind === 'trainNo' && /^[0-9A-Za-z]{1,6}$/.test(String(x.no || ''))) return { id: str(x.id, 20) || 'n' + uid(), kind: 'trainNo', sys: x.sys === 'hsr' ? 'hsr' : 'tra', no: String(x.no), type: str(x.type, 12), dep: hhmm(x.dep), from, to };
  return null;
}
export function cleanPrefs(p) {
  const d = defaultPrefs();
  if (!p || typeof p !== 'object') return d;
  for (const k of Object.keys(MODES)) d.modes[k] = p.modes?.[k] !== false;
  // Nothing at all allowed is everything.
  if (!Object.values(d.modes).some(Boolean)) d.modes = defaultPrefs().modes;
  d.bike30 = p.bike30 === true;
  if (p.swap30 === 'on' || p.swap30 === 'off') d.swap30 = p.swap30;
  // 偏好電輔車 (偏好): every trip starts with the ⚡ on; off unless the person turned it on.
  d.ebike = p.ebike === true;
  d.tpass = str(p.tpass, 12);
  d.maps = p.maps === 'apple' ? 'apple' : 'google';
  return d;
}

const cleanStation = s => (s && s.id && ['tra', 'hsr', 'metro'].includes(s.sys) ? { sys: s.sys, id: str(s.id, 16), name: str(s.name, 20), ...(s.op ? { op: str(s.op, 8) } : {}) } : null);

export function cleanData(d) {
  if (!d || typeof d !== 'object') return emptyData();
  const groups = (Array.isArray(d.groups) ? d.groups : [])
    .slice(0, MAX_GROUPS)
    .map(g => ({ id: str(g?.id, 20) || 'g' + uid(), name: str(g?.name, 16) || W('群組', 'Group'), items: (Array.isArray(g?.items) ? g.items : []).map(cleanItem).filter(Boolean).slice(0, MAX_ITEMS) }));
  return {
    v: 1,
    groups: groups.length ? groups : emptyData().groups,
    places: (Array.isArray(d.places) ? d.places : []).map(cleanPlace).filter(Boolean).slice(0, MAX_PLACES),
    trips: (Array.isArray(d.trips) ? d.trips : [])
      .filter(x => !isHereEnd(x))
      .map(x => (x && coord(x.lat) != null ? { name: str(x.name, 40), lat: coord(x.lat), lon: coord(x.lon), t: Number(x.t) || 0, ...gidOf(x), ...timesOf(x) } : null))
      .filter(Boolean)
      .slice(0, 10),
    trains: (Array.isArray(d.trains) ? d.trains : [])
      .map(x => (x && cleanStation(x.from) && cleanStation(x.to) ? { from: cleanStation(x.from), to: cleanStation(x.to), t: Number(x.t) || 0 } : null))
      .filter(Boolean)
      .slice(0, 8),
    layers: Object.fromEntries(Object.keys(LAYERS).map(k => [k, d.layers?.[k] !== false])),
    saved: (Array.isArray(d.saved) ? d.saved : []).map(cleanSaved).filter(Boolean).filter(t => !tripOver(t)).slice(0, MAX_SAVED),
    pins: (Array.isArray(d.pins) ? d.pins : []).map(cleanPin).filter(Boolean).slice(0, MAX_PINS),
    prefs: cleanPrefs(d.prefs),
    t: Number(d.t) || 0
  };
}

export const encodeData = d => `t1:${JSON.stringify(cleanData(d))}`;
export function decodeData(text) {
  if (typeof text !== 'string' || !text.startsWith('t1:')) return null;
  try {
    return cleanData(JSON.parse(text.slice(3)));
  } catch {
    return null;
  }
}
// The newer copy wins.
export const mergeData = (mine, theirs) => (!theirs ? mine : !mine || (theirs.t || 0) >= (mine.t || 0) ? theirs : mine);

// A recent search or trip goes to the front, once.
export function remember(list, item, key, max) {
  return [item, ...list.filter(x => key(x) !== key(item))].slice(0, max);
}
// The times a trip was planned to a place (`ts`, ms), the last dozen: when
// the person goes there, for 建議's 常去 (suggest.mjs usualTrip).
const MAX_TIMES = 12;
const timesOf = x => {
  const ts = (Array.isArray(x?.ts) ? x.ts : []).map(Number).filter(t => Number.isFinite(t) && t > 0).slice(-MAX_TIMES);
  return ts.length ? { ts } : {};
};
// A place to the front of 最近; `went`: a trip planned to it now (one time a
// half hour, however often it's planned again).
// Where you are now is never a recent (feedback: 目前位置 · 0 公尺 in 最近): it's always
// there as 目前位置 itself, and a spot you stood on once is no destination.
export const isHereEnd = p => Boolean(p?.here) || /^(目前位置|現在位置|我的位置|Here|Current location|My location)$/i.test(String(p?.name || '').trim());
export function rememberTrip(list, p, { now = Date.now(), went = false } = {}) {
  if (isHereEnd(p)) return list.filter(x => !isHereEnd(x));
  const old = list.find(x => tripKey(x) === tripKey(p));
  let ts = old?.ts || [];
  if (went) ts = [...ts.filter(t => now - t > 30 * 60_000), now];
  return remember(list, { name: p.name, lat: p.lat, lon: p.lon, t: now, ...(p.gid ? { gid: p.gid } : {}), ...timesOf({ ts }) }, tripKey, 10);
}
export const trainKey = x => `${x.from.sys}:${x.from.id}>${x.to.sys}:${x.to.id}`;
export const tripKey = x => `${x.lat.toFixed(4)},${x.lon.toFixed(4)}`;
// The modes allowed, as the proxy's `modes=` list.
export const modeList = prefs => Object.keys(MODES).filter(k => prefs?.modes?.[k] !== false);

// Moving one entry up or down a list.
export function move(list, i, by) {
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
