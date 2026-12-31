// A search's rows for places: the place asked for before its parts and shops, and each place once.
// The map's search and what an AI app is told (../../ask.mjs) list them the same way.
import { meters, stationKey } from './util.mjs';

// One row a place: the same name (台/臺, spaces and brackets aside) once when
// it's the same spot (within 300 m, the same address, or one without a
// place on the map), the first copy kept (yours, then stations, then the
// search's). Feedback: 星城購物中心 listed over and over.
const STATION_KINDS = new Set(['tra', 'hsr', 'metro']);
// The place before its parts: a search's rows by how much they are the place
// asked for, the search's own order kept within each (feedback, 高雄駁二: 駁二藝術特區
// under 高雄駁二藝術特區 大勇區 C5倉庫). A part: a name with more after a space or
// in brackets (… 大勇區 C5倉庫), or a car park, door, warehouse or stop of it.
// Then: a name that starts with what was typed (the city in front aside), then one
// that has it, then the rest.
const CITY = /^(臺|台)?(北|中|南|東)?(新北|桃園|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江|基隆|高雄|臺北|台北|臺中|台中|臺南|台南)(市|縣)?/;
const PART = /(停車場|停車格|出口|入口|出入口|\d+號?門|門口|倉庫|廁所|站牌|月台|服務台|售票處|ATM)$/i;
// (Any case: 桃園sogo finds 遠東SOGO. A branch after a space, 遠東SOGO 中壢店,
// is the place, not a part of it. A shop in it is under it: another brand in
// front of what was typed, JINS遠東SOGO百貨…, or a dash, IKIGAI燒肉專門店-中壢SOGO店,
// feedback: four shops in 中壢 SOGO over SOGO itself.)
export function mainFirst(rows, typed) {
  const core = (String(typed || '').replace(/\s+/g, '').replace(CITY, '') || String(typed || '')).toLowerCase();
  const bare = s => String(s || '').replace(/\s+/g, '').replace(CITY, '').toLowerCase();
  const name = r => String(r.name || '').trim();
  const branch = r => /^\S+\s+\S{1,6}(分)?店$/.test(name(r));
  const part = r => (!branch(r) && /\S\s+.*[一-鿿]/.test(name(r))) || /[(（]/.test(r.name || '') || PART.test(name(r));
  const shop = r => {
    const b = bare(r.name);
    const at = b.indexOf(core);
    return at > 0 && (/[a-z]{2,}/.test(b.slice(0, at)) || /[-－–]/.test(name(r)));
  };
  const tier = r => (part(r) ? 3 : 0) + (shop(r) ? 1 : 0) + (bare(r.name).startsWith(core) ? 0 : bare(r.name).includes(core) ? 1 : 2);
  return rows.map((r, i) => ({ r, i, t: tier(r) })).sort((a, b) => a.t - b.t || a.i - b.i).map(x => x.r);
}
export function uniqueResults(rows) {
  const norm = s => String(s || '').replace(/台/g, '臺').replace(/[\s()（）・·\-]/g, '').toLowerCase();
  const kept = [];
  for (const r of rows) {
    const n = norm(r.name);
    const at = kept.findIndex(k => {
      if ((r.gid && (k.gid === r.gid || k.id === r.gid)) || (r.id && (k.id === r.id || k.gid === r.id))) return true;
      // A station and Google's names for it (台鐵月港車站, 月港火車站, 月港 at
      // its door; feedback: four rows for one station): one, the station's.
      const st = STATION_KINDS.has(k.kind) ? k : STATION_KINDS.has(r.kind) ? r : null;
      const other = st === k ? r : k;
      if (st && !STATION_KINDS.has(other.kind) && Number.isFinite(other.lat) && stationKey(other.name.replace(/^(臺|台)鐵/, '')) === stationKey(st.name.replace(/^(臺|台)鐵/, '')) && meters(st.lat, st.lon, other.lat, other.lon) < 450) return true;
      // (星城購物中心 and 星城購物中心 Big City at the same door: one.)
      const kn = norm(k.name);
      if (kn !== n) return Number.isFinite(k.lat) && Number.isFinite(r.lat) && Math.min(kn.length, n.length) >= 3 && (kn.includes(n) || n.includes(kn)) && meters(k.lat, k.lon, r.lat, r.lon) < 150;
      if (!Number.isFinite(k.lat) || !Number.isFinite(r.lat)) return norm(k.sub) === norm(r.sub) || !k.sub || !r.sub;
      return meters(k.lat, k.lon, r.lat, r.lon) < 300 || (r.sub && norm(k.sub) === norm(r.sub));
    });
    if (at < 0) kept.push(r);
    // The same place twice: its full name kept (遠東星城購物中心, not 星城購物,
    // feedback), in the first one's place; a pinned place stays yours.
    else if (kept[at].kind !== 'place' && !STATION_KINDS.has(kept[at].kind) && norm(r.name).length > norm(kept[at].name).length) kept[at] = { ...r, dist: r.dist ?? kept[at].dist };
  }
  return kept;
}
