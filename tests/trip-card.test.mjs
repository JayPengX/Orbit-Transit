// 我的's trip as a picture, not a heap of words (Jay 2026-12-11: "all just word, feel null"):
// each way a little route, the place it leaves and the place it reaches as their own coloured
// glyphs joined by a line, its time big beside it; its days a week strip, the days it runs lit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tripCardHtml } from '../public/lib/tab-me.mjs';

const home = { id: 'h', name: '家', icon: 'home', lat: 24.8, lon: 120.97 };
const school = { id: 's', name: '學校', icon: 'school', lat: 24.79, lon: 121 };
const trip = { id: 't', name: '上學', from: { name: '家', lat: 24.8, lon: 120.97 }, to: { name: '學校', lat: 24.79, lon: 121 }, days: [1, 2, 3, 4, 5], time: '08:00', by: 'arrive', back: '16:45', alt: [{ days: [3, 5], back: '15:50' }] };

test('a trip: each way its two places’ glyphs joined, its time beside; its days a week strip', () => {
  const html = tripCardHtml(trip, [home, school]);
  const ends = [...html.matchAll(/class="ot-tl-end" data-k="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(ends, ['home', 'school', 'school', 'home'], 'there and back, each end its own glyph');
  assert.equal((html.match(/class="ot-tl-line"/g) || []).length, 2, 'a line joining each way');
  const week = [...html.matchAll(/<i class="ot-wk(?: on)?"/g)].map(m => m[0].includes('on'));
  assert.deepEqual(week, [true, true, true, true, true, false, false], '一 to 五 lit, 六 日 not');
  assert.match(html, /<b>08:00<\/b>/);
  assert.match(html, /<b>16:45<\/b>/);
  assert.match(html, /class="ot-tl-alt">[^<]*週三、五[^]*?15:50/, 'the days that leave earlier, as a pill');
});

test('a trip from where you are: that end is 目前位置', () => {
  const html = tripCardHtml({ ...trip, from: null, back: '', alt: [] }, [home, school]);
  assert.deepEqual([...html.matchAll(/class="ot-tl-end" data-k="(\w+)"/g)].map(m => m[1]), ['locate', 'school']);
});
