// What an AI app is told (ask.mjs): the app's own plans, trains and notices, in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rideItem } from '../public/lib/store.mjs';

const DAY = '2026-11-05';
const clock = Date.now;
Date.now = () => Date.parse(`${DAY}T09:00:00+08:00`);
const fx = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const stations = fx('rail-stations');
const tdxStation = s => ({ StationUID: s.key, StationID: s.id, StationName: { Zh_tw: s.name, En: s.en }, StationPosition: { PositionLat: s.lat, PositionLon: s.lon }, StationClass: s.cls });
const NORMAL = [{ Title: '正常營運', Status: 1 }];
let down = false;
const answers = [
  [/Rail\/TRA\/Station\?/, () => ({ Stations: stations.filter(s => s.sys === 'tra').map(tdxStation) })],
  [/Rail\/THSR\/Station(\?|&|$)/, () => stations.filter(s => s.sys === 'hsr').map(tdxStation)],
  [/TRA\/DailyTrainTimetable/, () => fx('rail-day/tra')],
  [/THSR\/DailyTimetable/, () => fx('rail-day/hsr')],
  [/THSR\/AlertInfo/, () => NORMAL],
  [/TRA\/Alert/, () => ({ Alerts: [] })],
  [/TRA\/(StationOfLine|Line)/, () => ({ StationOfLines: [], Lines: [] })],
  [/Metro\/Alert/, () => (down ? null : { Alerts: [] })]
];
globalThis.fetch = async input => {
  const url = decodeURIComponent(String(input?.url || input)).replace(/[?&]qt=door/, '').replace(/.*[?&]p=/, '');
  const got = answers.find(([re]) => re.test(url))?.[1]();
  return got ? new Response(JSON.stringify(got), { headers: { 'Content-Type': 'application/json' } }) : new Response('{}', { status: 404 });
};
const { default: ask, planRow, topWays, cityCode } = await import('../ask.mjs');
test.after(() => (Date.now = clock));

test('a city as people write it, and never a guess', () => {
  assert.deepEqual(['台中', '臺中市', 'Taichung', 'Taichung City', '新竹縣', 'taipei', '公路客運'].map(cityCode), ['Taichung', 'Taichung', 'Taichung', 'Taichung', 'HsinchuCounty', 'Taipei', 'InterCity']);
  assert.equal(cityCode('東京'), null);
  assert.equal(cityCode(''), null);
});

const T0 = Date.parse(`${DAY}T10:00:00+08:00`);
const at = m => T0 + m * 60_000;
const walk = (a, b, d, dep) => ({ mode: 'walk', from: { name: a }, to: { name: b }, dist: d, dur: 300, dep: at(dep), arr: at(dep + 5) });
const ride = { mode: 'bus', short: '示範1路', headsign: '往示範高中', from: { name: '示範國中' }, to: { name: '示範高中' }, dep: at(7), arr: at(27), dur: 1200, stops: 9, live: { at: at(7) }, next: [at(17), at(32)] };

test('a way as the card says it: when to leave, each ride, and live told from the timetable’s', () => {
  const p = planRow({ legs: [walk('家', '示範國中', 320, 0), ride, walk('示範高中', '示範高中', 12, 27)], dep: at(0), arr: at(28), dur: 1680, transfers: 0, walk: 332, fareText: 'NT$15', tags: ['推薦', '即時'] });
  assert.deepEqual([p.leave, p.arrive, p.minutes, p.fare], ['10:00', '10:28', 28, 'NT$15']);
  assert.deepEqual(p.steps.map(s => s.by), ['步行', '公車'], 'a few steps across the pavement aren’t a step');
  assert.deepEqual([p.steps[1].line, p.steps[1].toward, p.steps[1].time, p.steps[1].then], ['示範1路', '示範高中', '即時', '10:17、10:32']);
  const planned = planRow({ legs: [{ ...ride, live: { at: at(7), planned: true } }], dep: at(7), arr: at(27), dur: 1200, transfers: 0, walk: 0 });
  assert.equal(planned.steps[0].time, '時刻表');
  // Too late for the time asked: said, never passed off as in time.
  assert.equal(planRow({ legs: [ride], dep: at(7), arr: at(27), dur: 1200, deadline: at(20) }).late, '晚 7 分到');
});

test('the ways shown: each kind’s best, the weak ones only when there’s room', () => {
  const list = [{ id: 1, lead: true }, { id: 2, lead: false }, { id: 3, lead: true, weak: true }, { id: 4, lead: true }];
  assert.deepEqual(topWays(list, 3).map(p => p.id), [1, 4, 3]);
});

test('trains between two stations: each railway its own list, from the day’s own timetable', async () => {
  const out = await ask.rail({ from: '左營', to: '台北', time: '08:30', limit: 3 });
  assert.equal(out.trains['高鐵'].length, 3);
  assert.ok(out.trains['高鐵'].every(t => /^高鐵 \d+/.test(t.train) && t.leave >= '08:30' && t.arrive > t.leave));
  assert.equal(out.day, `${DAY}（星期四）`);
  const by = await ask.rail({ from: '左營', to: '台北', sys: 'hsr', time: '12:00', by: 'arrive', limit: 2 });
  assert.ok(by.trains['高鐵'].length && by.trains['高鐵'].every(t => t.arrive <= '12:00'));
});

test('one train by its number: every stop with its time; one that doesn’t run is said', async () => {
  const out = await ask.rail({ train: '0108', sys: 'hsr' });
  assert.equal(out.train, '高鐵 0108');
  assert.match(out.stops[0], /^左營 \d\d:\d\d$/);
  await assert.rejects(ask.rail({ train: '99999' }), e => e.say && /No train 99999/.test(e.message));
});

test('what can’t be asked is said in a sentence, with what to give instead', async () => {
  for (const [q, a, re] of [
    ['rail', { from: '台北' }, /from and to/],
    ['rail', { from: '台北', to: '東京' }, /No 台鐵 or 高鐵 station/],
    ['rail', { from: '台北', to: '左營', time: '9點' }, /HH:MM/],
    ['bus', {}, /Give the route/],
    ['bus', { route: '1', city: '東京' }, /No city or county/],
    ['bus', { route: '1', city: '台中' }, /couldn’t be read/],
    ['plan', { from: { lat: 35.6, lon: 139.7 }, to: '台北車站' }, /outside Taiwan/]
  ])
    await assert.rejects(ask[q](a), e => e.say === true && re.test(e.message), `${q} ${JSON.stringify(a)}`);
});

test('notices: running as usual only when they were read; a source that couldn’t be is named', async () => {
  down = true;
  const out = await ask.notices({});
  assert.match(out.unread, /臺北捷運/);
  assert.doesNotMatch(out.note, /as usual/);
  down = false;
  Date.now = () => Date.parse(`${DAY}T10:00:00+08:00`);
  assert.match((await ask.notices({})).note, /running as usual/);
});

test('a stop followed keeps the ride and the same ride back, as 公車站牌 does', () => {
  const st = (n, d) => ({ uid: `${n}${d}`, name: n, lat: 25, lon: 121.5 });
  const ways = [
    { dir: 0, headsign: '往丙', stops: [st('甲', 0), st('乙', 0), st('丙', 0)] },
    { dir: 1, headsign: '往甲', stops: [st('丙', 1), st('乙', 1), st('甲', 1)] }
  ];
  const r = { city: 'Taipei', uid: 'TPE1', name: '示範1' };
  const x = rideItem(r, ways, ways[0], ways[0].stops[0], ways[0].stops[2]);
  assert.equal(x.n, 2);
  assert.deepEqual([x.off.stop, x.back.stop, x.back.dir, x.back.off.stop], ['丙', '丙', 1, '甲']);
  const one = rideItem(r, ways, ways[0], ways[0].stops[1]);
  assert.deepEqual([one.stop, one.off, one.back], ['乙', undefined, undefined]);
});
