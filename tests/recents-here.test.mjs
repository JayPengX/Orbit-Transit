// 目前位置 is never a recent (feedback): not saved, and wiped from copies that kept it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rememberTrip, cleanData, emptyData, isHereEnd } from '../public/lib/store.mjs';

test('where you are is never saved to 最近', () => {
  const list = [{ name: '月港車站', lat: 23.4984, lon: 120.9284, t: 1 }];
  assert.deepEqual(rememberTrip(list, { name: '目前位置', lat: 23.5, lon: 120.93 }), list);
  assert.deepEqual(rememberTrip(list, { here: true, name: 'x', lat: 23.5, lon: 120.93 }), list);
  assert.deepEqual(rememberTrip(list, { name: 'Here', lat: 23.5, lon: 120.93 }), list);
  assert.equal(rememberTrip(list, { name: '星河', lat: 23.47, lon: 120.9 }).length, 2);
});

test('a 目前位置 kept before is dropped when the data is read', () => {
  const d = { ...emptyData(), trips: [{ name: '目前位置', lat: 23.5, lon: 120.93, t: 2 }, { name: '學校', lat: 23.49, lon: 120.92, t: 1 }] };
  const out = cleanData(d);
  assert.deepEqual(out.trips.map(x => x.name), ['學校']);
  assert.equal(isHereEnd({ name: '學校' }), false);
});
