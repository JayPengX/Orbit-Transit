// What an AI app can ask of Orbit Transit (Orbit-Core's connector, mcp/transit.js), answered by the
// app's own code: the same planner, bus times, timetables and notices the screens are drawn from,
// said in words. Deployed with the site as a private Worker (Orbit-Core deploy/ask-worker.mjs);
// nothing here knows who asks: a question is two points, a route's name, a station.
//
// A place is { name, lat, lon }, or the name alone (a station, else Google's search as the map's box
// does it). Times are Taiwan's. Each answer has a link that opens the app.
import { searchPlaces, placeDetails, townships, useSession, tdx } from './public/lib/api.mjs';
import { planTrip } from './public/lib/planner.mjs';
import { settled } from './public/lib/steady.mjs';
import { emptyData, MODES, rideItem } from './public/lib/store.mjs';
import { mainFirst, uniqueResults } from './public/lib/results.mjs';
import { cityRoutes, findRoutes, routeStops, routeSchedule, stopTimes, routeEtaMended, etaMap, etaText, etaFor, norm, INTERCITY, stopGroups, routeCity } from './public/lib/bus.mjs';
import { stationsAround, etaStops, bikesAround } from './public/lib/near.mjs';
import { routeLines } from './public/lib/shapes.mjs';
import { railStations, railNetwork, traBoard, traTrain, traLive, hsrBoard, legFare, dayTrips } from './public/lib/raildata.mjs';
import { findStations, journeys } from './public/lib/rail.mjs';
import { MAPS, OPERATORS, loadSystem, stationBoard, stationExits } from './public/lib/metro.mjs';
import { metroPlans } from './public/lib/metroroute.mjs';
import { loadNotices, routeStatus, ensureBus, ensureRunning, metroNotices } from './public/lib/service.mjs';
import { routeFares, fareBetween, fareRows } from './public/lib/fare.mjs';
import { CITIES, NEAR_CITIES, cityAt, cityOf, cityShort } from './public/lib/city.mjs';
import { tpassOf, TPASSES } from './public/lib/tpass.mjs';
import { trainName as named } from './public/lib/ui.mjs';
import { tw, twAt, addDays, hm, meters, inTaiwan, stationKey, isRide } from './public/lib/util.mjs';

// (No one is signed in here: the door's own data token goes on each ask in its place, deploy/ask-worker.mjs whereTo.)
useSession({ ensureToken: async () => 'door' });

const APP = 'https://orbit.jaypengx.com/transit/';
const MIN = 60_000;
const WEEK = '日一二三四五六';
const say = message => Object.assign(new Error(message), { say: true });
const has = v => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
// An object without its empty parts: an answer says only what's known.
const tidy = o => Object.fromEntries(Object.entries(o).filter(([, v]) => has(v)));
const within = (p, ms, or = null) => Promise.race([Promise.resolve(p).catch(() => or), new Promise(r => setTimeout(() => r(or), ms))]);
const unread = what => say(`${what} couldn’t be read just now. Try again in a minute.`);
const mins = ms => Math.round(ms / MIN);
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const isClock = t => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(t || ''));
const T = s => String(s || '').trim().replace(/台/g, '臺');
// A clock time, with its day when it isn't today's.
const when = (ms, today = tw().date) => {
  const t = tw(ms);
  return t.date === today ? t.hm : `${t.date.slice(5).replace('-', '/')} ${t.hm}`;
};
// A day and a clock asked for → ms (the day left out: today, or tomorrow when that time has gone by an hour).
function askedAt({ date, time }, now = Date.now()) {
  if (date && !isDay(date)) throw say('date is YYYY-MM-DD (Taiwan).');
  if (time && !isClock(time)) throw say('time is HH:MM, 24-hour, Taiwan.');
  if (!time) return date && date !== tw(now).date ? twAt(date, '08:00') : null;
  const clock = time.padStart(5, '0');
  const t = twAt(date || tw(now).date, clock);
  if (date) return t;
  return t < now - 60 * MIN ? twAt(addDays(tw(now).date, 1), clock) : t;
}

// ---- Places -------------------------------------------------------------------------------------

const metroAll = () => Promise.all(MAPS.flatMap(m => m.systems).map(s => loadSystem(s).catch(() => ({ stations: [] })))).then(l => l.flatMap(s => s.stations));
const RAIL_NAME = { tra: s => `${s.name}車站（台鐵）`, hsr: s => `高鐵${s.name}站`, metro: s => `${s.name}（${OPERATORS[s.op || s.sys] || '捷運'}）` };
const spotName = s => (RAIL_NAME[s.sys] || (x => x.name))(s);
const sysSaid = q => (/高鐵|hsr|thsr/i.test(q) ? 'hsr' : /捷運|輕軌|mrt|metro/i.test(q) ? 'metro' : /火車|臺鐵|車站$|tra\b/i.test(q) ? 'tra' : null);

// Places by a name or an address, best first: [{ name, address, lat, lon, id }].
async function placesFor(q, near = null) {
  const out = await searchPlaces(q, near?.lat != null ? { lat: near.lat, lon: near.lon } : {});
  return uniqueResults(mainFirst((out.items || []).map(i => ({ kind: i.lat != null ? 'geo' : 'google', id: i.id, name: i.name, sub: i.sub, lat: i.lat, lon: i.lon, dist: i.dist })), q));
}
async function located(p) {
  if (Number.isFinite(p.lat)) return p;
  const d = p.id ? await placeDetails(p.id).catch(() => null) : null;
  return Number.isFinite(d?.lat) ? { ...p, lat: d.lat, lon: d.lon } : null;
}
// One place to start from or go to: given with its spot, else a railway station by its name, else the search's first.
async function point(p, label, near = null) {
  const q = String(typeof p === 'string' ? p : p?.name || '').trim();
  if (Number.isFinite(p?.lat) && Number.isFinite(p?.lon)) {
    if (!inTaiwan(p.lat, p.lon)) throw say(`${label} is outside Taiwan: Orbit Transit covers Taiwan only.`);
    return { name: q || `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`, lat: p.lat, lon: p.lon };
  }
  if (!q) throw say(`Give ${label}: a place’s name or address, a station, or lat/lon.`);
  const said = sysSaid(T(q));
  if (said === 'tra' || said === 'hsr') {
    const key = stationKey(T(q).replace(/^(臺鐵|高鐵)/, ''));
    const hit = (await railStations().catch(() => [])).find(s => s.sys === said && stationKey(s.name) === key);
    if (hit) return { name: spotName(hit), lat: hit.lat, lon: hit.lon };
  }
  for (const r of (await placesFor(q, near)).slice(0, 2)) {
    const at = await located(r);
    if (at && inTaiwan(at.lat, at.lon)) return tidy({ name: at.name, lat: at.lat, lon: at.lon, address: at.sub });
  }
  const hit = findStations(await railStations().catch(() => []), q)[0];
  if (hit) return { name: spotName(hit), lat: hit.lat, lon: hit.lon };
  throw say(`No place in Taiwan found for "${q}". Try a fuller name, an address, or lat/lon.`);
}
const cityAtPoint = async pt => cityAt(await townships().catch(() => []), pt.lat, pt.lon)?.city || null;

// ---- A trip -------------------------------------------------------------------------------------

const MODE = { walk: '步行', bike: 'YouBike', bus: '公車', tra: '台鐵', hsr: '高鐵', metro: '捷運', lightrail: '輕軌', ferry: '渡輪' };
function step(l) {
  const late = l.live?.delay;
  const live = l.mode === 'bus' && l.live ? (l.live.planned ? '時刻表' : '即時') : undefined;
  return tidy({
    by: MODE[l.mode] || l.mode,
    line: isRide(l) ? l.short || l.name : undefined,
    toward: isRide(l) && l.headsign ? l.headsign.replace(/^往/, '') : undefined,
    from: l.rent?.name && l.mode === 'bike' ? l.rent.name : l.from?.name,
    to: l.ret?.name && l.mode === 'bike' ? l.ret.name : l.to?.name,
    leave: hm(l.dep),
    arrive: hm(l.arr),
    minutes: mins((l.dur || (l.arr - l.dep) / 1000) * 1000),
    metres: l.mode === 'walk' || l.mode === 'bike' ? Math.round(l.dist || 0) : undefined,
    stops: isRide(l) ? l.stops : undefined,
    time: live,
    late: late ? `晚 ${late} 分` : undefined,
    bikes: l.mode === 'bike' && l.rent ? `${(l.rent.bikes || 0) + (l.rent.ebike || 0)} 台可借、還車站 ${l.ret?.ret ?? '?'} 個空位` : undefined,
    then: isRide(l) && l.next?.length ? l.next.slice(0, 3).map(t => hm(t)).join('、') : undefined
  });
}
// A way there, as the app's card says it.
export function planRow(p) {
  return tidy({
    leave: when(p.dep),
    arrive: when(p.arr),
    minutes: mins(p.dur * 1000 || p.arr - p.dep),
    changes: p.transfers || 0,
    walkMetres: Math.round(p.walk || 0),
    fare: p.fareText || undefined,
    labels: p.tags,
    late: p.deadline && p.arr > p.deadline ? `晚 ${mins(p.arr - p.deadline)} 分到` : undefined,
    steps: p.legs.filter(l => l.mode !== 'walk' || (l.dist || 0) > 30 || p.legs.length === 1).map(step)
  });
}
// What's shown first and worth showing: the ways that lead their kind, best first.
export const topWays = (plans, n) => plans.filter(p => p.lead !== false && !p.weak).concat(plans.filter(p => p.weak && p.lead !== false)).slice(0, n);

async function plan({ from, to, date, time, by = 'depart', modes, tpass = '', ebike = false, limit = 4 }) {
  const now = Date.now();
  const at = askedAt({ date, time }, now);
  const [a, b] = await Promise.all([point(from, 'from'), point(to, 'to')]);
  if (meters(a.lat, a.lon, b.lat, b.lon) < 40) throw say('from and to are the same place.');
  if (at && at < now - 2 * 3_600_000) throw say('That time has gone by: leave time out for now, or give a later one.');
  const data = emptyData();
  const only = modes && typeof modes === 'object' ? Object.fromEntries(Object.keys(MODES).map(k => [k, modes[k] !== false])) : null;
  if (only && !Object.values(only).some(Boolean)) throw say('Every mode is off: leave at least one on (bus, tra, hsr, metro, bike).');
  if (tpassOf(tpass)) data.prefs.tpass = tpass;
  const out = await settled(await planTrip(data, a, b, { at, by: at && by === 'arrive' ? 'arrive' : 'depart', modes: only, ebike }), 7000);
  const plans = topWays(out.plans, Math.min(8, Math.max(1, limit)));
  if (!plans.length) throw say(out.error?.status ? 'The timetables couldn’t be read just now. Try again in a minute.' : `No way found from ${a.name} to ${b.name} at that time by public transport, YouBike or on foot.`);
  return tidy({
    from: a.name,
    to: b.name,
    asked: at ? `${when(at)} ${by === 'arrive' ? '前到' : '出發'}` : '現在出發',
    now: hm(now),
    ways: plans.map(planRow),
    note: plans.some(p => p.legs.some(l => l.live && !l.live.planned)) ? 'Bus times marked 即時 are live and move: ask again just before leaving.' : undefined,
    link: `${APP}#go`
  });
}

// ---- Buses --------------------------------------------------------------------------------------

const cityName = code => CITIES.find(c => c[0] === code)?.[1] || (code === INTERCITY ? '公路客運' : code);
// A city as a person writes it (台中, Taichung, 新竹縣) → TDX's.
export function cityCode(v) {
  const q = T(v);
  if (!q) return null;
  if (/公路客運|國道客運|intercity/i.test(q)) return INTERCITY;
  const en = q.toLowerCase().replace(/[^a-z]/g, '').replace(/(city|county)$/, '');
  return cityOf(q) || CITIES.find(([c, n]) => c.toLowerCase() === q.toLowerCase().replace(/\s/g, '') || n.startsWith(q))?.[0] || (en.length > 3 && CITIES.find(([c]) => c.toLowerCase().replace(/county$/, '') === en)?.[0]) || null;
}
// (Several cities' by one number, none named: the biggest cities' first.)
const BIG = ['Taipei', 'NewTaipei', 'Taoyuan', 'Taichung', 'Tainan', 'Kaohsiung', 'Hsinchu', 'Keelung'];
const bigFirst = r => (BIG.includes(r.city) ? BIG.indexOf(r.city) : 99);
// The routes by that name: a city's and 公路客運's when it's given or known from a place, else every city's.
async function routesNamed(name, cities) {
  const where = cities.length ? [...new Set([...cities, INTERCITY])] : [...CITIES.map(c => c[0]), INTERCITY];
  const lists = await Promise.all(where.map(c => cityRoutes(c).catch(() => [])));
  if (!lists.some(l => l.length)) throw unread('The bus routes');
  const bare = String(name).replace(/(路公車|公車|路|號公車)$/, '');
  const rank = cities.length ? r => where.indexOf(r.city) : bigFirst;
  const found = findRoutes(lists.flat(), name, 40, rank);
  const list = found.length ? found : findRoutes(lists.flat(), bare, 40, rank);
  const exact = list.filter(r => norm(r.name) === norm(name) || norm(r.name) === norm(bare));
  return exact.length ? exact : list;
}
const routeLine = r => `${r.name}（${cityName(r.city)}，${r.from} ⇄ ${r.to}）`;
const wayStop = (way, q) => {
  const k = norm(q).replace(/站$/, '');
  return way.stops.find(s => norm(s.name) === norm(q)) || way.stops.find(s => norm(s.name).replace(/站$/, '') === k) || way.stops.find(s => norm(s.name).includes(k));
};
const etaSaid = v => {
  const t = etaText(v);
  return t.main === '—' ? '' : [t.main, t.sub].filter(Boolean).join('・');
};
const everySaid = f => `${f.from}–${f.to} 每 ${f.min && f.max && f.min !== f.max ? `${f.min}–${f.max}` : f.min || f.max} 分`;
// The timetable at one stop on a day, short: the times, or how often.
function timesSaid(sched, stop, way, date) {
  const { times, every } = stopTimes(sched, { stopUID: stop.uid, name: stop.name, dir: way.dir }, date, new Date(`${date}T00:00:00Z`).getUTCDay());
  return tidy({ times, every: times.length ? undefined : every.map(everySaid) });
}
const WHO = { adult: '全票', student: '學生', child: '兒童', elder: '敬老', care: '愛心', half: '半票' };
const fareSaid = f => (!f ? undefined : f.kind === 'free' ? '免費' : fareRows(f.fares).map(r => `${WHO[r.who] || r.who} ${r.cash ?? r.card} 元${r.card != null && r.cash != null ? `（電子票證 ${r.card} 元）` : ''}`).join('、') || undefined);

// The route asked for: a city's when it's given or known from a place; several by one name, the one with the stops asked for.
async function routePicked({ route, city, near, stop, to }) {
  if (!route) throw say('Give the route: its number or name (307, 紅5, 1610).');
  let cities = [];
  if (city) {
    const c = cityCode(city);
    if (!c) throw say(`No city or county called "${city}" in Taiwan. Write it like 臺中市 or Taichung.`);
    cities = [c];
  } else if (Number.isFinite(near?.lat)) {
    const c = await cityAtPoint(near);
    if (c) cities = [c, ...(NEAR_CITIES[c] || [])];
  }
  let list = await routesNamed(route, cities);
  if (!list.length && cities.length && !city) list = await routesNamed(route, []);
  if (!list.length) throw say(`No bus route "${route}"${city ? ` in ${cityName(cities[0])}` : ''}. Check the number, or ask transit_near for the routes at a place.`);
  // (Several by one name: the one with the stops asked for, else the first, the others named.)
  let picked = list[0];
  let ways = await routeStops(picked, near).catch(() => []);
  const fits = w => (!stop || w.some(x => wayStop(x, stop))) && (!to || w.some(x => wayStop(x, to)));
  if ((stop || to) && !fits(ways))
    for (const r of list.slice(1, 9)) {
      const w = await routeStops(r, near).catch(() => []);
      if (fits(w)) {
        [picked, ways] = [r, w];
        break;
      }
    }
  if (!ways.length) throw say(`${routeLine(picked)}: its stops couldn’t be read just now. Try again in a minute.`);
  if (stop && !ways.some(w => wayStop(w, stop))) throw say(`${routeLine(picked)} has no stop like "${stop}". Its stops: ${ways[0].stops.map(s => s.name).join('、').slice(0, 600)}`);
  return { picked, ways, list };
}
async function bus({ route, city, near, stop, to, date }) {
  if (date && !isDay(date)) throw say('date is YYYY-MM-DD (Taiwan).');
  const { picked, ways, list } = await routePicked({ route, city, near, stop, to });
  const today = tw().date;
  const day = date || today;
  await within(Promise.all([ensureBus([routeCity(picked.uid) || '']), ensureRunning(picked.city)]), 2500);
  const [eta, sched, fares] = await Promise.all([day === today ? within(routeEtaMended(picked, ways, w => routeLines(picked, w)), 9000) : null, routeSchedule(picked, near).catch(() => []), to ? within(routeFares(picked), 6000, []) : []]);
  // One pattern a way: the main one, or the one with the stops asked for.
  const dirs = [...new Set(ways.map(w => w.dir))].map(d => {
    const of = ways.filter(w => w.dir === d);
    return of.find(w => (!stop || wayStop(w, stop)) && (!to || wayStop(w, to))) || of[0];
  });
  const at = (w, s) => etaSaid(etaFor(eta, { stopUID: s.uid, routeUID: picked.uid, dir: w.dir }));
  let shown = dirs;
  if (stop && to) {
    const right = dirs.filter(w => w.stops.indexOf(wayStop(w, stop)) >= 0 && w.stops.indexOf(wayStop(w, to)) > w.stops.indexOf(wayStop(w, stop)));
    if (!right.length) throw say(`${routeLine(picked)} doesn’t run from "${stop}" to "${to}". transit_plan finds a way between two places.`);
    shown = right;
  } else if (stop) shown = dirs.filter(w => wayStop(w, stop));
  const status = routeStatus(picked.uid, picked.name);
  return tidy({
    route: picked.name,
    city: cityName(picked.city),
    ends: `${picked.from} ⇄ ${picked.to}`,
    now: hm(Date.now()),
    day: day === today ? undefined : `${day}（星期${WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()]}）`,
    status: status ? tidy({ what: status.label, why: status.notice?.title, detail: status.notice?.text?.slice(0, 300) }) : undefined,
    ways: shown.map(w => {
      const s = stop ? wayStop(w, stop) : null;
      const e = to ? wayStop(w, to) : null;
      const first = w.stops[0];
      return tidy({
        toward: w.headsign,
        at: s?.name,
        next: s ? at(w, s) : undefined,
        off: e?.name,
        stopsBetween: s && e ? w.stops.indexOf(e) - w.stops.indexOf(s) : undefined,
        fare: s && e ? fareSaid(fareBetween(fares, w, s, e)) : undefined,
        timetable: timesSaid(sched, s || first, w, day),
        timetableAt: s ? undefined : first.name,
        stops: s ? undefined : w.stops.map(x => [x.name, at(w, x)].filter(Boolean).join('：'))
      });
    }),
    others: list.filter(r => r !== picked).slice(0, 8).map(routeLine),
    link: `${APP}#times`
  });
}

// A route's stop as 公車站牌 keeps it (store.mjs rideItem): `to` where the person gets off, or the end it goes toward.
async function busStop({ route, city, near, stop, to }) {
  if (!stop) throw say('Give the stop’s name.');
  const { picked, ways } = await routePicked({ route, city, near, stop });
  const on = ways.filter(w => wayStop(w, stop));
  if (!to) return rideItem(picked, ways, on[0], wayStop(on[0], stop));
  const ride = on.find(w => w.stops.indexOf(wayStop(w, to)) > w.stops.indexOf(wayStop(w, stop)));
  const way = ride || on.find(w => norm(w.headsign).includes(norm(to)));
  if (!way) throw say(`${routeLine(picked)} doesn’t run from "${stop}" to "${to}".`);
  return rideItem(picked, ways, way, wayStop(way, stop), ride ? wayStop(ride, to) : null);
}

// ---- What's around a place ------------------------------------------------------------------------

// The next buses at the stops near a point, a stop once (its two sides told apart by where each goes).
async function busesNear(pt, { n = 5, r = 500, name = '' } = {}) {
  let list = (await stationsAround(pt.lat, pt.lon, r).catch(() => [])).map(s => ({ ...s, d: meters(pt.lat, pt.lon, s.lat, s.lon) })).filter(s => s.d <= r);
  if (name) {
    const k = norm(name).replace(/(公車站|站牌|站)$/, '');
    const named = list.filter(s => norm(s.name).includes(k));
    if (named.length) list = named;
  }
  const groups = stopGroups(list).map(g => ({ ...g, d: Math.min(...(g.group || [g]).map(x => x.d ?? 0)) })).sort((a, b) => a.d - b.d).slice(0, n);
  const stops = groups.flatMap(g => (g.group || [g]).flatMap(x => x.stops || []));
  const wanted = [...new Map(stops.map(s => [s.stopUID, { uid: s.stopUID, scope: s.scope || routeCity(s.routeUID) || INTERCITY }])).values()].slice(0, 120);
  const eta = await within(etaStops(wanted).then(rows => etaMap(rows)), 9000);
  return groups.map(g => {
    const seen = new Map();
    for (const s of (g.group || [g]).flatMap(x => x.stops || [])) {
      const v = etaFor(eta, { stopUID: s.stopUID, routeUID: s.routeUID });
      const said = v ? etaSaid(v) : '';
      const old = seen.get(s.routeUID);
      const sec = v?.sec ?? (v?.next ? (v.next - Date.now()) / 1000 : Infinity);
      if (!old || sec < old.sec) seen.set(s.routeUID, { route: s.route, said, sec });
    }
    const rows = [...seen.values()].sort((a, b) => a.sec - b.sec);
    return tidy({ stop: g.name, metres: Math.round(g.d), buses: rows.filter(x => x.said).slice(0, 14).map(x => `${x.route}：${x.said}`), otherRoutes: rows.filter(x => !x.said).map(x => x.route).slice(0, 30) });
  });
}
const bikeRow = s => tidy({ station: s.name, metres: Math.round(s.d), bikes: s.bikes || 0, ebikes: s.ebike || undefined, docks: s.ret, closed: s.ok === false ? '暫停營運' : undefined });

async function near({ place, stop = '', show = ['bus', 'bike', 'rail'], limit = 5 }) {
  const pt = await point(place ?? stop, 'place');
  const n = Math.min(12, Math.max(1, limit));
  const want = k => show.includes(k);
  const [buses, bikes, rail, metro] = await Promise.all([
    want('bus') ? busesNear(pt, { n, r: stop ? 700 : 500, name: stop }) : [],
    want('bike') ? within(bikesAround(pt.lat, pt.lon), 9000, []) : [],
    want('rail') ? railStations().catch(() => []) : [],
    want('rail') ? within(metroAll(), 8000, []) : []
  ]);
  const by = l => l.map(s => ({ ...s, d: meters(pt.lat, pt.lon, s.lat, s.lon) })).sort((a, b) => a.d - b.d);
  const out = tidy({
    place: pt.name,
    address: pt.address,
    now: hm(Date.now()),
    busStops: buses,
    youbike: by(bikes || []).filter(s => s.d <= 1000).slice(0, n).map(bikeRow),
    stations: by([...rail, ...(metro || []).map(s => ({ ...s, sys: 'metro' }))]).filter(s => s.d <= 3000).slice(0, 4).map(s => ({ station: spotName(s), metres: Math.round(s.d) })),
    link: `${APP}#map`
  });
  if (!out.busStops && !out.youbike && !out.stations) out.note = 'Nothing running within a short walk was found.';
  return out;
}

async function places({ query, near: at, limit = 5 }) {
  const list = (await placesFor(String(query || ''), at)).slice(0, Math.min(10, Math.max(1, limit)));
  const spots = (await Promise.all(list.map(p => located(p).catch(() => null)))).filter(p => p && inTaiwan(p.lat, p.lon));
  if (!spots.length) throw say(`No place in Taiwan found for "${query}".`);
  return { places: spots.map(p => tidy({ name: p.name, address: p.sub, lat: Number(p.lat.toFixed(5)), lon: Number(p.lon.toFixed(5)) })) };
}

// ---- Trains -------------------------------------------------------------------------------------


// (The screens' space that never breaks a line, a plain one here.)
const trainName = t => named(t).replace(/\u00a0/g, ' ');
async function station(q, sys = null) {
  const said = sys || sysSaid(T(q));
  const list = findStations(await railStations(), T(q).replace(/^(臺鐵|高鐵)/, ''));
  const hit = list.find(s => s.sys === said) || list[0];
  if (!hit) throw say(`No 台鐵 or 高鐵 station called "${q}".`);
  return { hit, all: list.filter(s => stationKey(s.name) === stationKey(hit.name)) };
}

async function rail({ from, to, station: at, train, date, time, by = 'depart', sys, limit = 6 }) {
  const now = Date.now();
  const today = tw(now).date;
  if (sys && !['tra', 'hsr'].includes(sys)) throw say('sys is tra (台鐵) or hsr (高鐵).');
  if (date && !isDay(date)) throw say('date is YYYY-MM-DD (Taiwan).');
  const n = Math.min(20, Math.max(1, limit));
  // One train: its stops, and where it is now.
  if (train) {
    const no = String(train).replace(/\D/g, '');
    const trips = (await dayTrips(date || today)).filter(t => String(t.no).replace(/^0+/, '') === no.replace(/^0+/, '') && (!sys || t.sys === sys));
    if (!trips.length) throw say(`No train ${train} on ${date || today}.`);
    const names = new Map((await railStations()).map(s => [s.key, s.name]));
    const t = trips[0];
    const live = t.sys === 'tra' && (!date || date === today) ? await within(traTrain(t.no), 6000) : null;
    return tidy({ train: trainName(t), toward: t.headsign?.replace(/^往/, ''), day: date || today, now: live ? `${live.name ? `${live.status === 2 ? '離開' : '在'}${live.name}・` : ''}${live.delay ? `晚 ${live.delay} 分` : '準點'}` : undefined, stops: t.stops.map(s => `${names.get(s.st) || s.st} ${hm(s.dep || s.arr)}`), link: `${APP}#times` });
  }
  // A station's next trains.
  if (at && !(from && to)) {
    const { hit, all } = await station(at, sys);
    const said = sys || sysSaid(T(at));
    const list = said ? [hit] : all;
    const boards = await Promise.all(
      list.map(async s => {
        const rows =
          s.sys === 'hsr'
            ? (await hsrBoard(s.id)).map(r => tidy({ train: `高鐵 ${r.no}`, toward: r.dest, time: hm(r.dep) }))
            : (await traBoard(s.id)).filter(r => r.sched && r.sched + r.delay * MIN >= now - MIN && r.status !== 2).map(r => tidy({ train: `${r.type} ${r.no}`, toward: r.dest, time: hm(r.sched), late: r.delay ? `晚 ${r.delay} 分` : '準點', platform: r.platform }));
        return tidy({ station: spotName(s), next: rows.slice(0, n), note: rows.length ? undefined : 'No more trains listed right now.' });
      })
    );
    return { now: hm(now), boards, link: `${APP}#times` };
  }
  if (!from || !to) throw say('Give from and to (stations), or station for its next trains, or train for one train.');
  const [a, b] = await Promise.all([station(from, sys), station(to, sys)]);
  const t0 = askedAt({ date, time }, now) ?? now;
  const start = date && date !== today && !time ? twAt(date, '05:00') : t0;
  const net = await railNetwork(tw(start).date, by === 'arrive' ? {} : { next: tw(start).min >= 20 * 60 });
  // (Each railway its own list: 台鐵's from its station, 高鐵's from its own, both when the name has both.)
  const kinds = (sys ? [sys] : ['hsr', 'tra']).filter(k => a.all.some(s => s.sys === k) && b.all.some(s => s.sys === k));
  if (!kinds.length) throw say(`${spotName(a.hit)} and ${spotName(b.hit)} aren’t on one railway: transit_plan finds a way between them.`);
  const out = {};
  for (const k of kinds) {
    const [x, y] = [a, b].map(z => z.all.find(s => s.sys === k));
    if (x.key === y.key) throw say('from and to are the same station.');
    let list = journeys(net, x.key, y.key, by === 'arrive' ? start - 5 * 3_600_000 : start, { n: by === 'arrive' ? 30 : n, use: t => t.sys === k });
    if (by === 'arrive') list = list.filter(j => j.arr <= start).slice(-n);
    else list = list.slice(0, n);
    const live = k === 'tra' && start - now < 3 * 3_600_000 ? await within(traLive([x.key]), 5000) : null;
    const name = key => net.st.get(key)?.name || key;
    const fares = await Promise.all(list.map(j => within(Promise.all(j.legs.filter(l => !l.walk).map(legFare)), 6000)));
    out[k === 'hsr' ? '高鐵' : '台鐵'] = list.map((j, i) => {
      const rides = j.legs.filter(l => !l.walk);
      const late = live?.get(String(rides[0].trip.no))?.delay;
      const sum = fares[i]?.every(f => f != null) ? fares[i].reduce((p, q) => p + q, 0) : null;
      return tidy({
        train: rides.map(l => trainName(l.trip)).join(' → '),
        leave: when(j.dep, today),
        arrive: when(j.arr, today),
        minutes: mins(j.arr - j.dep),
        changeAt: rides.slice(1).map(l => name(l.from)),
        late: late ? `晚 ${late} 分` : late === 0 ? '準點' : undefined,
        fare: sum ? `NT$${sum}` : undefined,
        mayNotRun: rides.some(l => l.trip.maybe) ? '可能停駛' : undefined
      });
    });
  }
  const none = Object.values(out).every(l => !l.length);
  return tidy({ from: a.hit.name, to: b.hit.name, day: `${tw(start).date}（星期${WEEK[tw(start).dow]}）`, now: hm(now), trains: out, note: none ? 'No train left that day after that time.' : undefined, link: `${APP}#times` });
}

// ---- Metro --------------------------------------------------------------------------------------

async function metroStation(q, city = '') {
  const c = cityCode(city);
  const all = await metroAll();
  if (!all.length) throw unread('The metro’s stations');
  const k = stationKey(T(q).replace(/(捷運|輕軌|metro|mrt|站)/gi, ''));
  const inCity = s => !c || cityOfOp(s.op || s.sys).includes(c);
  const list = all.filter(inCity);
  const same = list.filter(s => stationKey(s.name) === k);
  const some = same.length ? same : list.filter(s => stationKey(s.name).includes(k) || (s.en || '').toLowerCase().includes(String(q).toLowerCase()));
  if (!k || !some.length) throw say(`No metro station called "${q}"${c ? ` in ${cityName(c)}` : ''}.`);
  return some;
}
const OP_CITY = { TRTC: ['Taipei', 'NewTaipei'], NTMC: ['NewTaipei'], NTDLRT: ['NewTaipei'], NTALRT: ['NewTaipei'], TRTCMG: ['Taipei'], TYMC: ['Taoyuan', 'NewTaipei', 'Taipei'], TMRT: ['Taichung'], KRTC: ['Kaohsiung'], KLRT: ['Kaohsiung'] };
const cityOfOp = op => OP_CITY[op] || [];

async function metro({ station: at, to, city, exits = false }) {
  const now = Date.now();
  const a = await metroStation(at, city);
  if (to) {
    const b = (await metroStation(to, city)).filter(x => a.some(y => MAPS.some(m => m.systems.includes(x.op) && m.systems.includes(y.op))));
    if (!b.length) throw say(`"${at}" and "${to}" aren’t on one metro network: transit_plan finds a way between them.`);
    const from = a.find(y => MAPS.some(m => m.systems.includes(b[0].op) && m.systems.includes(y.op)));
    const plans = (await metroPlans(from, b[0], now)).sort((x, y) => x.arr - y.arr).slice(0, 3);
    if (!plans.length) throw say(`No metro way found from ${from.name} to ${b[0].name}.`);
    return { from: spotName({ ...from, sys: 'metro' }), to: spotName({ ...b[0], sys: 'metro' }), now: hm(now), ways: plans.map(p => tidy({ minutes: mins(p.arr - p.dep), changes: Math.max(0, p.legs.filter(isRide).length - 1), lines: p.legs.filter(isRide).map(l => tidy({ line: l.name, toward: l.headsign, from: l.from.name, to: l.to.name, stops: l.stops, minutes: mins((l.dur || 0) * 1000) })) })), link: `${APP}#times` };
  }
  const group = a.filter(s => stationKey(s.name) === stationKey(a[0].name)).slice(0, 4);
  const boards = await Promise.all(group.map(s => stationBoard(s, now).catch(() => null)));
  const names = new Map((await Promise.all(group.map(s => loadSystem(s.op).catch(() => ({ lines: [] }))))).flatMap(s => s.lines.map(l => [`${s.sys}:${l.id}`, l.name])));
  const [out, notices] = await Promise.all([exits ? Promise.all(group.map(s => stationExits(s).catch(() => []))).then(l => l.flat()) : [], within(metroNotices([...new Set(group.map(s => s.op))]), 4000, [])]);
  const line = (s, id) => names.get(`${s.op}:${id}`) || id;
  return tidy({
    station: a[0].name,
    system: [...new Set(group.map(s => OPERATORS[s.op]))].join('、'),
    now: hm(now),
    next: group.flatMap((s, i) => (boards[i]?.rows || []).map(r => tidy({ line: line(s, r.line), toward: r.dest, trains: r.times.map(t => (r.live && t - now < 90_000 ? '進站中' : `${hm(t)}（${Math.max(0, mins(t - now))} 分）`)), live: r.live || undefined, every: r.every ? `每 ${r.every} 分` : undefined, note: r.note }))),
    firstLast: group.flatMap((s, i) => (boards[i]?.firstLast || []).map(f => `${line(s, f.line)} 往${f.dest}：首班 ${hm(f.first)}、末班 ${hm(f.last)}`)),
    exits: out.map(x => [`出口 ${x.id}`, x.desc, x.lift ? '有電梯' : '', x.escalator ? '有手扶梯' : ''].filter(Boolean).join('・')),
    notices: (notices || []).map(x => [x.title, x.text].filter(Boolean).join('：').slice(0, 300)),
    alsoCalled: a.length > group.length ? [...new Set(a.filter(s => !group.includes(s)).map(s => spotName({ ...s, sys: 'metro' })))].slice(0, 6) : undefined,
    link: `${APP}#times`
  });
}

// ---- What's stopped or changed --------------------------------------------------------------------

async function notices({ city, near: at }) {
  let c = city ? cityCode(city) : null;
  if (city && !c) throw say(`No city or county called "${city}" in Taiwan.`);
  if (!c && Number.isFinite(at?.lat)) c = await cityAtPoint(at);
  const cities = c && c !== INTERCITY ? [c] : [];
  const systems = c ? Object.keys(OP_CITY).filter(k => OP_CITY[k].includes(c)) : ['TRTC', 'TYMC', 'TMRT', 'KRTC', 'KLRT'];
  const list = await loadNotices({ cities, systems, kinds: ['tra', 'hsr', 'metro', ...(cities.length ? ['bus'] : [])] });
  // (A notice that couldn't be read is never "running as usual": each source asked again, from memory when it was in.)
  const NOTICE = { fresh: 180_000 };
  const sources = [['台鐵', 'basic/v3/Rail/TRA/Alert'], ['高鐵', 'basic/v2/Rail/THSR/AlertInfo'], ...systems.filter(k => /^(TRTC|TYMC|TMRT|KRTC|KLRT)$/.test(k)).map(k => [OPERATORS[k], `basic/v2/Rail/Metro/Alert/${k}`]), ...cities.map(k => [`${cityName(k)}公車`, `basic/v2/Bus/News/City/${k}`])];
  const missing = (await Promise.all(sources.map(([n, p]) => tdx(p, NOTICE).then(() => '', () => n)))).filter(Boolean);
  if (missing.length === sources.length) throw unread('The notices');
  return tidy({
    area: c ? cityName(c) : '全台（台鐵、高鐵、捷運）',
    now: hm(Date.now()),
    notices: list.map(x => tidy({ about: x.title, summary: x.sum, stopped: x.stop || undefined, detail: [...(x.lines || []), ...(x.said || []).map(n => [n.title, n.text !== n.title ? n.text : ''].filter(Boolean).join('：'))].slice(0, 12).map(t => String(t).slice(0, 240)) })),
    unread: missing.length ? `讀不到：${missing.join('、')}` : undefined,
    note: list.length ? undefined : missing.length ? 'Nothing announced by the ones that could be read.' : 'Nothing announced: running as usual.',
    link: `${APP}#map`
  });
}

const passes = async () => ({ passes: TPASSES.map(p => tidy({ id: p.id, name: p.name, price: p.price, cities: p.cities.map(cityName) })) });

export default { plan, bus, busStop, near, places, rail, metro, notices, passes, point: async ({ place }) => point(place, 'place') };
