import { test } from 'node:test';
import assert from 'node:assert/strict';

// tab-map.mjs needs a browser; its declutter is pure, read from the source.
const src = (await import('node:fs')).readFileSync(new URL('../public/lib/tab-map.mjs', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('const markBox'), src.indexOf('let planMarks'));
const { declutter } = new Function(body.replace('export function declutter', 'function declutter') + '\nreturn { declutter };')();

// feedback, the trip zoomed out near 楓林: the end, a YouBike station and the stop's name in one heap.
const end = { id: 'to', lat: 23.4925, lon: 120.8595, cls: 'dest' };
const bike = { id: 'pbike:1', lat: 23.4928, lon: 120.8585, cls: 'bike plan ok' };
const off = { id: 's2:9', lat: 23.4927, lon: 120.8572, cls: 'stopdot off', name: '示範路口' };
const dot = { id: 's2:8', lat: 23.4926, lon: 120.8571, cls: 'stopdot' };

test('zoomed out, the end wins its spot: the bike station and the stop name give way, the dots stay', () => {
  const out = declutter([bike, off, dot, end], 12);
  const by = Object.fromEntries(out.map(x => [x.id, x.cls]));
  assert.equal(by.to, 'dest');
  assert.match(by['pbike:1'], /tuck/);
  assert.match(by['s2:9'], /nolabel/);
  assert.equal(by['s2:8'], 'stopdot');
});
test('zoomed in, every mark and the name are back', () => {
  const out = declutter([bike, off, dot, end], 19);
  assert.ok(out.every(x => !/tuck|nolabel/.test(x.cls)));
});

// A walk's road path to a YouBike station inside a block went on past it and back (楓林, feedback).
const { meters } = await import('../public/lib/util.mjs');
const tsrc = src.slice(src.indexOf('export function trimEnds'), src.indexOf('// A trip\'s YouBike stations, where you take'));
const trimEnds = new Function('meters', tsrc.replace('export function', 'function') + '\nreturn trimEnds;')(meters);
test('a line that goes on past where it ends, and back, is cut where it stops coming nearer', () => {
  const stop = { lat: 23.4900, lon: 120.8600 };
  const station = { lat: 23.4900, lon: 120.8620 };
  // West along the road to the corner by the station, then on 300 m south past it.
  const path = [[23.49, 120.86], [23.49, 120.861], [23.4899, 120.8619], [23.491, 120.8619], [23.4927, 120.8618]];
  const out = trimEnds(path, stop, station);
  assert.deepEqual(out.at(-1), [station.lat, station.lon]);
  assert.equal(out.length, 4);
  // A straight way in is left as it is.
  const plain = [[23.49, 120.86], [23.49, 120.861], [23.49, 120.8619]];
  assert.deepEqual(trimEnds(plain, stop, station), plain);
});
