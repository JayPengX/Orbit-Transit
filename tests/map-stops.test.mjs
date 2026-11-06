// The map's bus stops (and the stops near you): the stations within 1 km of
// a point, from the weekly station tiles the proxy's bus builder writes
// (station/<City>/<lat>_<lon>.json, 0.05° each, every city's listed in
// station/index.json), read once and kept here. TDX's own search around a
// point was an advanced ask (7.5 basic ones' points) at each new ~200 m the
// map was moved to (2026-11-06: two at 雲谷 in one look); it's asked now only
// when a tile can't be had.
import test from 'node:test';
import assert from 'node:assert/strict';

const answer = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const LIST = { v: 1, built: '2026-11-06T10:24:00.000Z', tile: 0.05, cities: { Hsinchu: ['24.75_120.95', '24.80_120.95'], HsinchuCounty: ['24.70_121.05', '24.80_120.95'], InterCity: ['24.80_120.95', '25.00_121.55'], Taipei: ['25.00_121.55'] } };
const R = { HSZ3303: ['10', '10'], HSZ3373: ['20', '20'] };
const TILES = {
  // 月港站's two signs (~52 m and ~45 m from the point), one 1.5 km off (past 1000 m).
  'Hsinchu/24.80_120.95': { routes: R, stations: [['HSZ0', '1', '月港站', 'Yuegang Station', 23.49832, 120.92838, 'HSZ', 'W', [['HSZ00', 'HSZ3303'], ['HSZ07', 'HSZ3373']]], ['HSZ7', '2', '月港站', 'Yuegang Station', 23.4980, 120.92755, 'HSZ', 'E', [['HSZ70', 'HSZ3303']]], ['HSZ4', '3', '遠站', '', 23.4845, 120.928, 'HSZ', 'N', [['HSZ40', 'HSZ3373']]]] },
  // Across the tile's edge, 400 m south: read too.
  'Hsinchu/24.75_120.95': { routes: R, stations: [['HSZ1', '4', '南站', 'South', 23.5016, 120.928, 'HSZ', 'S', [['HSZ10', 'HSZ3373']]]] },
  'HsinchuCounty/24.80_120.95': { routes: { HSQ8539: ['7302', ''] }, stations: [['HSQ2', '7', '東門', '', 23.4970, 120.9275, 'HSZ', '', [['HSQ20', 'HSQ8539']]]] },
  'InterCity/24.80_120.95': { routes: { THB0279: ['1728', '1728'] }, stations: [['THB034718', '103245', '公園站', '', 23.49773, 120.92162, 'HSZ', 'W', [['THB724938', 'THB0279']]]] }
};

function fake(asked) {
  return async url => {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname + u.search).replace(/&qt=.*$/, '');
    asked.push(path);
    if (u.pathname === '/data/station/index.json') return answer(LIST);
    const t = /^\/data\/station\/(.+)\.json$/.exec(u.pathname);
    if (t) return TILES[t[1]] ? answer({ v: 1, city: t[1].split('/')[0], tile: t[1].split('/')[1], built: LIST.built, ...TILES[t[1]] }) : new Response('{"error":{"message":"Not found"}}', { status: 404 });
    if (u.pathname === '/transit/tdx' && /Bus\/Station\/NearBy/.test(u.searchParams.get('p') || ''))
      return answer([{ StationUID: 'TPE9', StationID: '9', StationName: { Zh_tw: '市政府' }, StationPosition: { PositionLat: 25.0405, PositionLon: 121.5655 }, Stops: [{ StopUID: 'TPE91', RouteUID: 'TPE10', RouteName: { Zh_tw: '藍5' } }], LocationCityCode: 'TPE', Bearing: 'E' }]);
    return answer([]);
  };
}

test("the map's bus stops from the station tiles kept here: TDX's search around the point never asked", async () => {
  const api = await import('../public/lib/api.mjs');
  const { stationsNear } = await import('../public/lib/bus.mjs');
  const { meters } = await import('../public/lib/util.mjs');
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = fake(asked);
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const got = await stationsNear(23.4984, 120.9284);
    // Within 1000 m of the point rounded to 0.002° (23.498, 120.928), nearest first, as TDX's search gave them.
    assert.deepEqual(
      got.map(s => [s.uid, Math.round(meters(23.498, 120.928, s.lat, s.lon))]),
      [['HSZ7', 45], ['HSZ0', 52], ['HSQ2', 122], ['HSZ1', 400], ['THB034718', 645]]
    );
    assert.deepEqual(got[1], { uid: 'HSZ0', id: '1', name: '月港站', lat: 23.49832, lon: 120.92838, cityCode: 'HSZ', bearing: 'W', routes: ['10', '20'], stops: [{ stopUID: 'HSZ00', routeUID: 'HSZ3303', route: '10' }, { stopUID: 'HSZ07', routeUID: 'HSZ3373', route: '20' }] });
    assert.equal(got[2].bearing, '');
    assert.deepEqual(got[2].routes, ['7302']);
    // Only the tiles near the point (both sides of a tile's edge), each read once; no TDX ask.
    assert.deepEqual(asked.filter(x => x.startsWith('/data/station/')).sort(), ['/data/station/Hsinchu/24.75_120.95.json', '/data/station/Hsinchu/24.80_120.95.json', '/data/station/HsinchuCounty/24.80_120.95.json', '/data/station/InterCity/24.80_120.95.json', '/data/station/index.json']);
    assert.equal(asked.filter(x => x.startsWith('/transit/')).length, 0);
    // The map moved 300 m: the same tiles, nothing asked at all.
    const n = asked.length;
    const moved = await stationsNear(23.4957, 120.9284);
    assert.ok(moved.some(s => s.uid === 'HSZ4') === false && moved.length >= 4);
    // No city's tile near (the mountains): no stops, and nothing asked.
    assert.deepEqual(await stationsNear(23.5, 121.0), []);
    assert.equal(asked.length, n);
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});

test("a station tile that can't be had: TDX's search around the point, as before", async () => {
  const api = await import('../public/lib/api.mjs');
  const { stationsNear } = await import('../public/lib/bus.mjs');
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = fake(asked);
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    // (Taipei's tile is there, 公路客運's isn't.)
    const got = await stationsNear(25.0405, 121.5655);
    assert.deepEqual(got.map(s => [s.uid, s.name, s.routes]), [['TPE9', '市政府', ['藍5']]]);
    assert.equal(asked.filter(x => /Bus\/Station\/NearBy\?\$spatialFilter=nearby\(25\.040,121\.566,1000\)/.test(x)).length, 1);
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});
