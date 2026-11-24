// Transit's places told to the family's notebook (kit family.mjs, Jay
// 2026-11-10): told once for each change, home/school/work by the place's
// icon, nothing on a kit without the notebook. (Saved trips aren't: nothing
// reads them since 問 Orbit went, 11-17.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { familyOf, shareFamily } from '../public/lib/family-share.mjs';

const data = {
  places: [{ id: 'p1', name: '家', icon: 'home', lat: 23.50, lon: 120.93 }, { id: 'p2', name: '月港高中', icon: 'school', lat: 23.51, lon: 120.92 }, { id: 'p3', name: '星城', icon: 'pin', lat: 23.49, lon: 120.93 }],
  trips: [{ id: 's1', name: '上學', from: null, to: { name: '月港高中', lat: 23.51, lon: 120.92 } }, { id: 's2', name: '', from: { name: '家', lat: 23.5, lon: 120.93 }, to: { name: '星城', lat: 23.49, lon: 120.93 } }]
};

test('familyOf: home/school/work by icon, never the saved trips', () => {
  assert.deepEqual(familyOf(data), {
    places: { home: { lat: 23.5, lon: 120.93, name: '家' }, school: { lat: 23.51, lon: 120.92, name: '月港高中' } }
  });
});

test('shareFamily: told once per change; an older kit (no notebook) is nothing and tried again later', async () => {
  const calls = [];
  const notebook = async () => ({ tell: (...a) => calls.push(['tell', ...a]), setPlace: (...a) => calls.push(['setPlace', ...a]) });
  assert.equal(await shareFamily(data, notebook), true);
  assert.deepEqual(calls.map(c => c.slice(0, 3)), [['setPlace', 'home', { lat: 23.5, lon: 120.93, name: '家' }], ['setPlace', 'school', { lat: 23.51, lon: 120.92, name: '月港高中' }]]);
  assert.deepEqual(calls[0].at(-1), 'transit');
  assert.equal(await shareFamily(data, notebook), false, 'nothing new');
  const moved = { ...data, places: [{ ...data.places[0], lat: 24.81 }] };
  assert.equal(await shareFamily(moved, async () => { throw new Error('no such module'); }), false);
  assert.equal(await shareFamily(moved, notebook), true, 'told once the notebook can be had');
});
