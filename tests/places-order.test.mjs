// Places in the order you set (Jay 2026-12-11: dragging 學校 above 家 in 我的 "seem to do
// nothing"): the map's 常用 row put 家, 公司, 學校 first whatever the order, so it never moved.
// A new 家 still starts at the front; you can move it from there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { favTiles } from '../public/lib/home.mjs';
import { withPlace } from '../public/lib/store.mjs';

const home = { id: 'h', name: '家', icon: 'home', lat: 24.8, lon: 120.97 };
const school = { id: 's', name: '學校', icon: 'school', lat: 24.79, lon: 121 };
const gym = { id: 'g', name: '健身房', icon: 'pin', lat: 24.81, lon: 120.98 };

test('常用 shows the places in your order', () => {
  const ids = html => [...html.matchAll(/data-fav="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids(favTiles([school, gym, home], null)), ['s', 'g', 'h']);
  assert.deepEqual(ids(favTiles([home, school], { lat: 24.8, lon: 120.97 })), ['h', 's']);
});

test('a new place goes last, a new 家 first', () => {
  assert.deepEqual(withPlace([school], gym).map(p => p.id), ['s', 'g']);
  assert.deepEqual(withPlace([school, gym], home).map(p => p.id), ['h', 's', 'g']);
});
