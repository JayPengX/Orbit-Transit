// 附近 (the map's sheet, 交通's stops): the stops around you with every bus
// due, read without TDX's search of the buses around a point. That search is
// an advanced ask (7.5 times a basic one's points), made again for each
// ~100 m and every 20 s, never shared: on 2026-11-06 it was most of what a
// phone on the map spent (0.9 points an hour of TDX's 200 a month). Now:
// the stations around you (TDX's, kept a day, one answer for everyone within
// ~200 m), then one ask a city for the nearest stops' buses (the proxy's
// /transit/eta, the city's one copy when many ask).
import test from 'node:test';
import assert from 'node:assert/strict';

const answer = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const h = { lat: 23.4984, lon: 120.9284 };
const station = (uid, name, dLat, stops) => ({ StationUID: uid, StationID: uid.slice(3), StationName: { Zh_tw: name }, StationPosition: { PositionLat: h.lat + dLat, PositionLon: h.lon }, Stops: stops.map(([s, r, n]) => ({ StopUID: s, RouteUID: r, RouteName: { Zh_tw: n } })), LocationCityCode: 'HSZ' });
// 月港車站 on two signs (44 m and 89 m), 紫雲路口 200 m, 無車站 278 m (no bus said there), 遠站 667 m (past 350 m).
const STATIONS = [
  station('HSZ6330', '月港車站', 0.0004, [['HSZ030', 'HSZ3303', '10'], ['THB730', 'THB8539', '7302']]),
  station('HSZ6337', '月港車站', -0.0008, [['HSZ037', 'HSZ3303', '10']]),
  station('HSZ6334', '紫雲路口', 0.0018, [['HSZ430', 'HSZ3373', '20']]),
  station('HSZ6331', '無車站', 0.0025, [['HSZ130', 'HSZ3343', '30']]),
  station('HSZ6338', '遠站', 0.006, [['HSZ830', 'HSZ3313', '40']])
];
const row = (stop, route, name, dir, extra) => ({ StopUID: stop, RouteUID: route, RouteName: { Zh_tw: name }, Direction: dir, StopStatus: 0, ...extra });
const ETA = {
  HSZ030: [row('HSZ030', 'HSZ3303', '10', 0, { EstimateTime: 300 })],
  // (The same route and way at the other sign, sooner: that one is the stop's.)
  HSZ037: [row('HSZ037', 'HSZ3303', '10', 0, { EstimateTime: 120 })],
  THB730: [row('THB730', 'THB8539', '7302', 1, { EstimateTime: 600 })],
  HSZ430: [row('HSZ430', 'HSZ3373', '20', 0, { EstimateTime: 60 })]
};

test('stops near you: the nearest by name, one ask a city for their buses, never TDX’s advanced search of buses', async () => {
  const api = await import('../public/lib/api.mjs');
  const { nearStops } = await import('../public/lib/bus-ui.mjs');
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async url => {
    const u = new URL(url);
    asked.push(decodeURIComponent(u.pathname + u.search).replace(/&qt=.*$/, ''));
    if (u.pathname === '/transit/eta') return answer((u.searchParams.get('stops') || '').split(',').flatMap(s => ETA[s] || []));
    if (u.pathname === '/transit/tdx' && /Bus\/Station\/NearBy/.test(u.searchParams.get('p') || '')) return answer(STATIONS);
    return answer([]);
  };
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const got = await nearStops(h, { n: 2, r: 350 });
    assert.deepEqual(
      got.map(s => [s.name, Math.round(s.dist), s.rows.map(r => `${r.route}:${r.v.sec}`)]),
      [
        ['月港車站', 44, ['10:120', '7302:600']],
        ['紫雲路口', 200, ['20:60']]
      ]
    );
    assert.equal(got[0].rows[1].city, 'InterCity');
    assert.equal(got[0].rows[0].stopUID, 'HSZ037');
    // No advanced ask of the buses around a point; the stations' (kept a day) and one ask a city.
    assert.equal(asked.filter(x => /EstimatedTimeOfArrival\/NearBy/.test(x)).length, 0);
    const eta = asked.filter(x => x.startsWith('/transit/eta')).sort();
    // (The nearest names and one more, for a stop with no bus said: 無車站's asked, 遠站's never.)
    assert.deepEqual(eta, ['/transit/eta?city=Hsinchu&stops=HSZ030,HSZ037,HSZ130,HSZ430', '/transit/eta?city=InterCity&stops=THB730']);
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});

// A trip's walks to the YouBike stations near its ends are asked from the
// end's spot on the map's ~40 m grid (planner.mjs spotOf, tab-map fromHere):
// planning from where you stand asked Google again for the five walks the
// map's strip had asked from 25 m away (2026-11-06), and each fix is a new
// point. A walk asked from the spot is the planner's walk from the end, either way round.
test("a trip's walks from its end's spot on the map's grid: asked once a spot, found from the end", async () => {
  const api = await import('../public/lib/api.mjs');
  const { spotOf } = await import('../public/lib/planner.mjs');
  const { walkLeg } = await import('../public/lib/plan.mjs');
  // Two fixes 15 m apart, one spot; the spot within ~28 m of each.
  const a = { lat: 23.49725, lon: 120.92965 };
  const b = { lat: 23.49715, lon: 120.92955 };
  assert.deepEqual(spotOf(a), spotOf(b));
  assert.deepEqual(spotOf(a), { lat: 23.4972, lon: 120.9296 });
  const station = { name: '月港火車站(前站一)', lat: 23.49811, lon: 120.92901 };
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/transit/walk')) {
      asked.push(u.searchParams.get('from'));
      return answer({ walks: [{ dist: 240, dur: 200 }], src: 'google' });
    }
    return new Response('', { status: 503 });
  };
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    await api.walksTo(spotOf(a), [station]);
    await api.walksTo(spotOf(b), [station]);
    assert.deepEqual(asked, ['23.49720,120.92960'], 'one ask for the spot, none for the second fix');
    assert.equal(walkLeg({ ...a, name: '' }, station, 0).dist, 240);
    assert.equal(walkLeg(station, { ...b, name: '' }, 0).dist, 240);
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});

// (12-29: a direct bus 2 minutes off was missing from a trip's list, and there on the same
// search again. A second city's feed was slow, and with it every city's live times were lost.)
test("one city's live times down never take away another's: its direct bus is still found, live", async () => {
  const api = await import('../public/lib/api.mjs');
  const { busLink } = await import('../public/lib/live.mjs');
  const { useWhere } = await import('../public/lib/near.mjs');
  const a = { name: '示範車站', lat: 24.1984, lon: 121.3284 };
  const b = { name: '示範公園', lat: 24.2284, lon: 121.3284 };
  // Two cities' lines, both from the station to the park.
  const packOf = (pre, uid, name) => ({ stops: { [`${pre}9A`]: [a.name, a.lat + 0.0005, a.lon], [`${pre}9B`]: [b.name, b.lat + 0.0005, b.lon] }, routes: [{ uid, name, ways: [[uid, '', 0, [`${pre}9A`, `${pre}9B`]]], sched: [] }] });
  const PACKS = { Hsinchu: packOf('HSZ', 'HSZ9901', '晨光7號'), Taoyuan: packOf('TAO', 'TAO9902', '示範9路') };
  const cells = Object.fromEntries([1209, 1210, 1211].flatMap(i => [6065, 6066, 6067].map(j => [`${i}_${j}`, [0, 1]])));
  const was = globalThis.fetch;
  globalThis.fetch = async url => {
    const u = new URL(url);
    const pack = Object.keys(PACKS).find(k => u.pathname.endsWith(`/bus/${k}.json`));
    if (pack) return answer(PACKS[pack]);
    if (u.pathname === '/transit/eta') return u.searchParams.get('city') === 'Taoyuan' ? new Response('', { status: 503 }) : answer([row('HSZ9A', 'HSZ9901', '晨光7號', 0, { EstimateTime: 420 })]);
    return answer([]);
  };
  useWhere({ cell: 0.02, packs: ['Hsinchu', 'Taoyuan'], cells });
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const got = await busLink(a, b);
    assert.deepEqual(got.map(x => [x.legs.find(l => l.mode === 'bus').name, x.live]), [['晨光7號', true]]);
  } finally {
    globalThis.fetch = was;
    useWhere(null);
    api.useSession(null);
  }
});
