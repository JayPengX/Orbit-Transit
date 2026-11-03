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
