// Small shared pieces: escaping, Taiwan time, distances, the two polyline
// encodings the planners use.

import { twHoliday } from '#kit/holidays.mjs';
import * as kitDays from '#kit/holidays.mjs';
import { dayOffOn } from '#kit/dayoff.mjs';
import { W, en } from '#kit/lang.mjs';
import { addDays } from '#kit/format.mjs';

export { escHtml as e } from '#kit/ui.mjs';

const TPE = 8 * 3_600_000;
// Taiwan's wall clock for a moment: { date: 'YYYY-MM-DD', hm: 'HH:MM', min (of the day), dow (0 = Sunday) }.
export function tw(t = Date.now()) {
  const d = new Date(t + TPE);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), hm: iso.slice(11, 16), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() };
}
// A Taiwan date and 'HH:MM[:SS]' (hours may pass 24 for after midnight) → ms.
// (Each date's midnight worked out once: a trip reads timetables thousands of times.)
const midnights = new Map();
export function twAt(date, hm) {
  const [h, m, s = 0] = String(hm).split(':').map(Number);
  let day = midnights.get(date);
  if (day === undefined) {
    if (midnights.size > 60) midnights.clear();
    midnights.set(date, (day = Date.parse(`${date}T00:00:00+08:00`)));
  }
  return day + ((h * 60 + m) * 60 + s) * 1000;
}
export const hm = t => (t == null ? '' : tw(t).hm);
export { addDays };
// TDX's ServiceDay keys, Sunday first (by a date's dow).
export const TDX_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK = '日一二三四五六';
const WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayLabel = (date, today = tw().date) => {
  if (date === today) return W('今天', 'Today');
  if (date === addDays(today, 1)) return W('明天', 'Tomorrow');
  const d = new Date(`${date}T12:00:00+08:00`).getUTCDay();
  return W(`${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${WEEK[d]}）`, `${WEEK_EN[d]} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`);
};

// Taiwan, what the app covers: the main island, 澎湖, 綠島, 蘭嶼, 金門 and 馬祖
// (each by its own box, so the coast of Fujian beside them, and 平潭, are
// out). The map stays inside TAIWAN_BOX; a place outside inTaiwan isn't one.
export const TAIWAN_BOX = { s: 21.7, n: 26.6, w: 117.9, e: 122.5 };
export function inTaiwan(lat, lon) {
  if (!(lat >= 21.8 && lat <= 26.5 && lon >= 118.1 && lon <= 122.3)) return false;
  if (lat >= 24.35 && lat <= 24.56 && lon >= 118.21 && lon <= 118.5) return true; // 金門
  if (lat >= 25.9 && lat <= 26.42 && lon >= 119.9 && lon <= 120.55) return true; // 馬祖
  if (lon < 119.25) return false; // the mainland's coast
  if (lat > 25.35 && lon < 121) return false; // 平潭 and the coast north of it
  return true;
}

// Minutes, written the way a timetable says them: 「8 分」, 「1 小時 5 分」.
export function minsText(sec) {
  // (Under half a minute, still a minute: a 30 m walk said 「0 分」, feedback.)
  const m = sec > 0 ? Math.max(1, Math.round(sec / 60)) : 0;
  if (m < 60) return W(`${m} 分`, `${m} min`);
  return W(`${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`, `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
}
export const distText = m => (m == null ? '' : m < 1000 ? `${Math.round(m / 10) * 10} ${W('公尺', 'm')}` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} ${W('公里', 'km')}`);

// Metres between two points.
export function meters(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180;
  const x = (bLon - aLon) * r * Math.cos(((aLat + bLat) / 2) * r);
  const y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}
export const near = (a, b) => meters(a.lat, a.lon, b.lat, b.lon);

// A leg on a bus, train or metro (not on foot or on a YouBike), and a plan's such legs.
export const isRide = l => Boolean(l) && l.mode !== 'walk' && l.mode !== 'bike';
export const rides = p => p.legs.filter(isRide);
// Rail (台鐵, 高鐵, the metro and light rail): it keeps its timetable, a late
// bus before it never moves it.
export const RAIL = new Set(['tra', 'hsr', 'metro', 'lightrail']);

// Walking: streets aren't straight (×1.3) at 83 m a minute, 5 km/h (Google's
// pace; 75, 4.5 km/h, until the owner's call of 2026-10-13).
export const WALK_M_MIN = 83;
// How old a TDX bus estimate is, in seconds, by when it was made (its
// DataTime): an estimate is counted from then, not from when it reached the
// phone (Hsinchu's buses make one about a minute, and the proxy keeps it a
// while: counted from now, "4 minutes" stayed 4 minutes, the countdown back
// up each time it was read; the owner). 0 without one; at most 5 minutes.
export const etaAge = (r, now = Date.now()) => {
  const t = Date.parse(r?.DataTime || '');
  return Number.isFinite(t) ? Math.min(300, Math.max(0, (now - t) / 1000)) : 0;
};
// The same, not capped (null without a DataTime). TDX's estimates are
// usually 1 to 3.5 minutes old when they reach the phone; one older than 4
// (ETA_STALE) is a feed that stopped: 快捷8號's froze at 17:37:54 on
// 2026-11-03, and at 17:43 富貴街口 still said 進站中 with the bus 5 minutes
// on (the owner took the wrong bus). Older than 15 (ETA_GHOST) it is no bus
// on the road at all (a tracker gone quiet hours ago).
export const ETA_STALE = 240;
export const ETA_GHOST = 900;
export const etaOld = (r, now = Date.now()) => {
  const t = Date.parse(r?.DataTime || '');
  return Number.isFinite(t) ? Math.max(0, (now - t) / 1000) : null;
};
export const walkSec = m => Math.round(((m * 1.3) / WALK_M_MIN) * 60);
// A walk of `m` metres as the crow flies, as shown and timed (the streets' ×1.3 in both).
export const walkGuess = m => ({ dist: Math.round(m * 1.3), sec: walkSec(m) });

// Google's encoded polyline → [[lat, lon]…].
export function decodeGoogle(str) {
  const out = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let shift = 0;
      let result = 0;
      let b;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i <= str.length);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d;
      else lon += d;
    }
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}

// HERE's flexible polyline (TDX's planner) → [[lat, lon]…].
const FLEX = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function decodeFlexible(str) {
  const vals = [];
  let shift = 0;
  let v = 0;
  for (const ch of str) {
    const n = FLEX.indexOf(ch);
    if (n < 0) return [];
    v |= (n & 0x1f) << shift;
    if (n & 0x20) shift += 5;
    else {
      vals.push(v);
      v = 0;
      shift = 0;
    }
  }
  if (vals.length < 2 || vals[0] !== 1) return [];
  const header = vals[1];
  const prec = 10 ** (header & 15);
  const third = (header >> 4) & 7;
  const dims = third ? 3 : 2;
  const out = [];
  let la = 0;
  let lo = 0;
  for (let i = 2; i + 1 < vals.length; i += dims) {
    const z = x => (x & 1 ? ~(x >> 1) : x >> 1);
    la += z(vals[i]);
    lo += z(vals[i + 1]);
    out.push([la / prec, lo / prec]);
  }
  return out;
}
export const decodeLine = (poly, fmt) => (!poly ? [] : fmt === 'f' ? decodeFlexible(poly) : decodeGoogle(poly));

// Saved on this device as JSON, never throwing: the kit's (readJson, writeJson).
// `fallback` when there's none or it can't be read; a value of null removes the key.
export { readJson, writeJson } from '#kit/orbit.mjs';
// The same, for a copy that's added to and saved back: UNREAD when the phone's
// storage couldn't be read (the kit's readJson answers `fallback` then, as for
// nothing there), so a failed read is never saved over what's kept. A copy
// that isn't JSON any more is nothing worth keeping: `fallback`, and the next
// save mends it.
export const UNREAD = Symbol('unread');
export function readSaved(key, fallback = null) {
  let raw;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return UNREAD;
  }
  try {
    return JSON.parse(raw || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

export const zh = v => {
  if (!v || typeof v !== 'object') return String(v ?? '');
  if (v.Zh_tw && v.En && !/[\u3400-\u9fff]/.test(v.En)) EN_NAMES.set(v.Zh_tw, cleanEn(v.En));
  return v.Zh_tw || v.En || '';
};
// Every stop, station and route TDX names in both languages, kept as it's read (Chinese →
// English), and shown(name): the name as the reader sees it, in English when TDX has one.
// (Only for showing: matching and keys stay on the Chinese.)
const EN_NAMES = new Map();
// (TDX joins some English names with _: Zhongli_Taoyuan.)
export const cleanEn = s => String(s || '').replace(/\s*_\s*/g, ' ').trim();
export const shown = name => (en && (EN_NAMES.get(name) || routeEn(name) || stopEn(name))) || name;
// A bus stop named for a station or a bus station TDX gives no English for
// (新竹站, 苗栗站 as a bus's headsign, 香山轉運站, a city's 火車站): the
// station's own English and the kind of place. (They were left in Chinese:
// "Walk to 新竹站", "Bus 5803 to 苗栗站".) Anything else as it is.
const STOP_WORDS = [[/^(.+?)(?:火車站|車站)(?:[（(][^)）]*[)）])?$/, 'Station'], [/^(.+?)(?:轉運站|總站)$/, 'Bus Station'], [/^(.+?)站$/, 'Station']];
const ALONE = { 火車站: 'Train Station', 車站: 'Station', 轉運站: 'Bus Station', 總站: 'Bus Terminal' };
export const stopEn = name => {
  const s = String(name ?? '').trim();
  if (ALONE[s]) return ALONE[s];
  for (const [re, word] of STOP_WORDS) {
    const m = re.exec(s);
    const base = m && (EN_NAMES.get(m[1]) || EN_NAMES.get(`${m[1]}站`));
    if (base) return `${base.replace(/\s+(?:Railway |Train |Bus )?Station$/i, '')} ${word}`;
  }
  return '';
};
// A route TDX names only in Chinese, when its words have plain English (藍線 Blue, 藍15區
// Blue 15, 11甲 11A, 世博3號 Expo 3); any other, as it is.
const ROUTE_WORDS = [[/藍線?/g, 'Blue '], [/綠線?/g, 'Green '], [/紅線?/g, 'Red '], [/[橘橙]線?/g, 'Orange '], [/黃線?/g, 'Yellow '], [/棕線?/g, 'Brown '], [/紫線?/g, 'Purple '], [/幹線/g, ' Trunk'], [/世博/g, 'Expo '], [/甲/g, 'A'], [/乙/g, 'B'], [/丙/g, 'C'], [/(\d)區/g, '$1'], [/號/g, '']];
const routeEn = name => {
  const t = ROUTE_WORDS.reduce((x, [re, to]) => x.replace(re, to), String(name ?? '')).replace(/\s+/g, ' ').trim();
  return t !== name && !/[\u3400-\u9fff]/.test(t) ? t : '';
};
export const learnName = (zhName, enName) => zhName && enName && !/[\u3400-\u9fff]/.test(enName) && EN_NAMES.set(zhName, cleanEn(enName));
export const uid = () => Math.random().toString(36).slice(2, 10);

// Taiwan's national holidays (the kit's holidays.mjs): a trip saved for
// weekdays only (家 → 學校) keeps the work calendar and skips them. And a
// typhoon day off where the trip goes (the kit's dayoff.mjs): 停課 there for
// a trip to a school, 停班 for any other.
// holidayOn('YYYY-MM-DD', trip?) → true on one.
const SCHOOL = /學|校|園|school|college|universit|class/i;
export const tripNeed = t => (SCHOOL.test(`${t?.name || ''} ${t?.to?.name || ''}`) ? 'class' : 'work');
// (A stop from later in the day leaves the morning's trip as it is.)
const offAllDay = o => Boolean(o && (!o.from || o.from <= '08:00'));
// (The 測試工具's 今天放假 switch, testing.mjs: today a day off, as a typhoon's.)
export const holidayOn = (date, trip = null) => Boolean(globalThis.ORBIT_TEST?.flags?.dayOff && date === tw().date) || Boolean(twHoliday(date)) || Boolean(trip?.to && Number.isFinite(trip.to.lat) && offAllDay(dayOffOn(date, { lat: trip.to.lat, lon: trip.to.lon }, tripNeed(trip))));
// A working day on Taiwan's calendar: not a weekend or a holiday, and a 補班
// Saturday is one.
export const workday = date => kitDays.twWorkday(date);
export const weekdaysOnly = days => days.length > 0 && !days.includes(0) && !days.includes(6);

// Google's and TDX's names for one route differ (快捷8經興隆大橋, 快捷8號;
// 藍1區間車, 藍1): the same when one is the other plus words, never 5 and 5608.
// Chinese numerals as digits too (Google's 快捷八號 is TDX's 快捷8號).
const NUM = { 〇: 0, 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const digits = s =>
  s.replace(/([一二三四五六七八九]?)十([一二三四五六七八九]?)/g, (_, a, b) => `${a ? NUM[a] : 1}${b ? NUM[b] : 0}`).replace(/[〇零一二兩三四五六七八九](?=[號号路線线支區]|$)/g, c => NUM[c]);
export const routeNorm = s => digits(String(s || '').replace(/\s+/g, '')).replace(/[號号线線]/g, '').replace(/[（(].*$/, '').replace(/台/g, '臺').toUpperCase();
export function sameRoute(a, b) {
  const x = routeNorm(a);
  const y = routeNorm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return l.startsWith(s) && !/\d/.test(l[s.length]) && !/^\d+$/.test(l.slice(s.length));
}

// A station's name however a source or a person writes it (台 or 臺, 臺鐵 or
// 高鐵 before it, 火車站, 車站 or 站 after): 竹北火車站, 臺鐵竹北車站 and 竹北 are one.
export const stationKey = n => {
  const s = String(n || '').replace(/\s+/g, '').replace(/台/g, '臺');
  return s.replace(/^(臺鐵|高鐵)/, '').replace(/(火車站|車站|站)$/, '') || s;
};
// A pinned way (plan.mjs pickSig) kept from before its lines were read by
// routeNorm (快捷八號 as 快捷8): read by the rule now, so the pin still holds.
export const pinSig = k => String(k).split('|').map(x => (/^(tra|hsr):/.test(x) ? x : x.replace(/^(\w+):(.*)$/, (_, m, n) => `${m}:${routeNorm(n)}`))).join('|');

// A trip's stretch on the map joined to the one before it and to its own stop (tab-map drawPlan, feedback:
// "the line should connect"): a gap of a few metres to 60 closed, a longer one left (a real walk).
export function joinedPath(path, l, prev = null, { near = 8, far = 60 } = {}) {
  if (!path?.length) return path || [];
  const gap = (a, b) => (a && b ? meters(a[0], a[1], b[0], b[1]) : 0);
  const out = [...path];
  const start = prev || (l.from?.lat != null ? [l.from.lat, l.from.lon] : null);
  const end = l.to?.lat != null ? [l.to.lat, l.to.lon] : null;
  if (start && gap(start, out[0]) > near && gap(start, out[0]) <= far) out.unshift(start);
  if (end && gap(out.at(-1), end) > near && gap(out.at(-1), end) <= far) out.push(end);
  return out;
}

