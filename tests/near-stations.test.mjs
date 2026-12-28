// 查時刻's station sheet: 附近 is always the stations nearest you, one that's
// also in 常用 among them (feedback, 12-28: the nearest station, kept in 常用,
// was left out of 附近, which read as missing it). Stations made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meters } from '../public/lib/util.mjs';

const src = readFileSync(new URL('../public/lib/tab-train.mjs', import.meta.url), 'utf8');
const load = async () => {
  const m = await import('../public/lib/tab-train.mjs').catch(() => ({}));
  if (m.nearStations) return m.nearStations;
  // (The module needs a page; its rule read from its source when it can't load.)
  const a = src.indexOf('export const nearStations');
  return new Function('meters', `return ${src.slice(src.indexOf('(', a), src.indexOf(';\n', a))}`)(meters);
};

const HERE = { lat: 23.6, lon: 120.7 };
const st = (key, name, dLat, dLon) => ({ key, name, sys: 'tra', lat: HERE.lat + dLat, lon: HERE.lon + dLon });
const LIST = [st('a', '示範溪口', 0.03, -0.03), st('b', '示範東', 0.006, 0.004), st('c', '示範林', 0.015, -0.004), st('d', '示範山', 0.012, 0.028), st('e', '示範港', 0.08, 0.05)];

test('附近: the three nearest, nearest first, with how far', async () => {
  const near = await load();
  const out = near(LIST, HERE);
  assert.deepEqual(out.map(([, s]) => s.name), ['示範東', '示範林', '示範山']);
  assert.ok(out[0][0] > 600 && out[0][0] < 800);
  assert.deepEqual(near(LIST, null), []);
});

test('附近 keeps a station that 常用 has too', () => {
  const a = src.indexOf('const close =');
  const line = src.slice(a, src.indexOf('\n', a));
  assert.equal(line.trim(), 'const close = near();');
});
