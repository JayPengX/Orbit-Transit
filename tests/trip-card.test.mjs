// 我的's trip reads at a glance (Jay 2026-12-17: a small grey 家 over a bold 學校 didn't say which
// way it went): each way where from → where to, its time beside it; its days said in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tripCardHtml } from '../public/lib/tab-me.mjs';

const home = { id: 'h', name: '家', icon: 'home', lat: 24.8, lon: 120.97 };
const school = { id: 's', name: '學校', icon: 'school', lat: 24.79, lon: 121 };
const trip = { id: 't', name: '上學', from: { name: '家', lat: 24.8, lon: 120.97 }, to: { name: '學校', lat: 24.79, lon: 121 }, days: [1, 2, 3, 4, 5], time: '08:00', by: 'arrive', back: '16:45', alt: [{ days: [3, 5], back: '15:50' }] };
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('a trip: there and back, each way from → to with its time; its days in words', () => {
  const t = text(tripCardHtml(trip, [home, school]));
  assert.match(t, /上學 平日/, 'its days: 平日');
  assert.match(t, /家 → 學校 08:00 抵達/, 'the way there');
  assert.match(t, /學校 → 家 16:45 出發/, 'the way back');
  assert.match(t, /週三、五 15:50 出發/, 'the days that leave earlier');
});

test('a trip from where you are: that end is 目前位置', () => {
  const t = text(tripCardHtml({ ...trip, from: null, back: '', alt: [] }, [home, school]));
  assert.match(t, /目前位置 → 學校 08:00 抵達/);
  assert.doesNotMatch(t, /學校 →/);
});
