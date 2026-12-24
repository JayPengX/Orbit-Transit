import test from 'node:test';
import assert from 'node:assert/strict';
import { bikeTrip, bikeOnly } from '../public/lib/plan.mjs';

// 偏好電輔車 (the plans card's ⚡): of two stations about as near, the one with 電輔車 there now.
const at = { name: '家', lat: 23.5, lon: 120.93 };
const to = { name: '示範大', lat: 23.506, lon: 120.907 };
const st = (uid, lat, lon, bikes, ebike) => ({ uid, name: uid, lat, lon, bikes, ebike, ret: 10, ok: true });
const bikes = [st('near', 23.4997, 120.9298, 12, 0), st('ebike', 23.4991, 120.9294, 3, 4), st('far-e', 23.4955, 120.934, 0, 9), st('end', 23.5058, 120.9072, 5, 5)];
const ride = legs => legs.find(l => l.mode === 'bike');

test('without the preference: the nearest station, a plain YouBike', () => {
  const r = ride(bikeTrip(at, to, bikes, 0, { first: true }));
  assert.equal(r.rent.uid, 'near');
  assert.equal(r.ebike, false);
});

test('preferring 電輔車: the one about as near with some, ridden faster; never one far off for it', () => {
  const plain = ride(bikeTrip(at, to, bikes, 0, { first: true }));
  const r = ride(bikeTrip(at, to, bikes, 0, { first: true, prefer: true }));
  assert.equal(r.rent.uid, 'ebike');
  assert.equal(r.ebike, true);
  assert.ok(r.dur < plain.dur);
  // (Only the far station has 電輔車: the near one's YouBike stays.)
  const r2 = ride(bikeTrip(at, to, bikes.filter(s => s.uid !== 'ebike'), 0, { first: true, prefer: true }));
  assert.equal(r2.rent.uid, 'near');
  assert.equal(r2.ebike, false);
});

test('all the way by bike, preferring 電輔車: one way, by 電輔車', () => {
  const ways = bikeOnly(at, to, bikes, 0, { prefer: true });
  assert.equal(ways.length, 1);
  assert.ok(ways[0].legs.some(l => l.ebike));
});

// 我的's 偏好電輔車 (feedback): off unless turned on; on, a station's 電輔車 counted first.
import { cleanPrefs } from '../public/lib/store.mjs';
import { bikeStats, useEbikeFirst } from '../public/lib/look.mjs';

test('偏好電輔車 in 我的: off by default, kept only as a real on', () => {
  assert.equal(cleanPrefs(undefined).ebike, false);
  assert.equal(cleanPrefs({}).ebike, false);
  assert.equal(cleanPrefs({ ebike: 'yes' }).ebike, false);
  assert.equal(cleanPrefs({ ebike: true }).ebike, true);
});

test('偏好電輔車 on: a station card counts its 電輔車 before its regular bikes; off, as always', () => {
  const s = { bikes: 7, ebike: 3, ret: 5 };
  const order = html => [...html.matchAll(/<b class="num">(\d+)<\/b>/g)].map(m => m[1]).join(',');
  useEbikeFirst(() => false);
  assert.equal(order(bikeStats(s)), '7,3,5');
  useEbikeFirst(() => true);
  assert.equal(order(bikeStats(s)), '3,7,5');
  useEbikeFirst(() => false);
});

// Jay 12-24: a station with bikes at the door, 電輔車 only at one 230 m off, a ride of about 3.5 km.
// Without 偏好電輔車, the way is the door's YouBike; the walk for a 電輔車 only when it's 5 minutes sooner.
test('not preferring 電輔車: never a walk past the bikes at the door for one a couple of minutes quicker', () => {
  const door = { name: '示範公園', lat: 23.5, lon: 120.93 };
  const goal = { name: '示範路口', lat: 23.5, lon: 120.9645 };
  const here = [st('door', 23.50005, 120.93005, 2, 0), st('e-off', 23.498, 120.9295, 0, 6), st('goal', 23.5001, 120.9643, 5, 5)];
  const ways = bikeOnly(door, goal, here, 0);
  assert.equal(ways.length, 1);
  assert.equal(ride(ways[0].legs).rent.uid, 'door');
  assert.equal(ride(ways[0].legs).ebike, false);
  // (A long ride, where the 電輔車 is well over 5 minutes sooner: both offered.)
  const far = { name: '示範高中', lat: 23.5, lon: 121.03 };
  const there = [...here.slice(0, 2), st('far', 23.5001, 121.0298, 5, 5)];
  const long = bikeOnly(door, far, there, 0);
  assert.equal(long.length, 2);
  assert.ok(long.some(w => ride(w.legs).ebike && ride(w.legs).rent.uid === 'e-off'));
});
