// A route sheet's bus icon, on the real 晨光7號 toward 星河火車站 of
// 2026-11-03 (the owner's screenshot, 17:28): 鹿角山 17 分, 月牙廠 18 分, 蘆花
// 20 分, then 青瓷 19:00 and 青瓷國小 19:02 (the timetable), 高鐵月港站 28 分,
// and a red bus drawn between 青瓷國小 and 高鐵月港站 where none was. TDX had
// the one bus's live times at every stop; 青瓷's and 青瓷國小's were thrown out
// because the timetable times only 雲谷醫院 → 月牙廠, so theirs were the
// first stop's plus a ride guessed from the distance (18:00 for a bus there at
// 17:49), and a stop without a live time then read as "a new bus after it".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveTrusted } from '../public/lib/live.mjs';
import { parseStops } from '../public/lib/bus.mjs';
import { busBetween, busAt } from '../public/lib/bus-ui.mjs';

const F = name => JSON.parse(readFileSync(new URL(`./fixtures/bus-7-b/${name}`, import.meta.url), 'utf8'));
const [way] = parseStops(F('ways.json'));
const sched = F('sched.json');
const t = hm => Date.parse(`2026-11-03T${hm}:00+08:00`);
const at = name => way.stops.findIndex(s => s.name === name);

test('a live bus at a stop the timetable doesn’t time is taken when a run left the first stop for it', () => {
  // 青瓷: the 17:00 from 雲谷醫院, guessed there at 18:00, there at 17:45.
  assert.equal(liveTrusted(sched, way, at('青瓷'), t('17:45')), true);
  assert.equal(liveTrusted(sched, way, at('青瓷國小'), t('17:46')), true);
  // Before the day's first run has left (06:00): a bus resting with its tracker on.
  assert.equal(liveTrusted(sched, way, at('青瓷'), t('05:30')), false);
  // A stop the timetable does time keeps its own window: 鹿角山 at 15:30, its next run 16:34, is no bus.
  assert.equal(liveTrusted(sched, way, at('鹿角山'), t('15:30')), false);
  assert.equal(liveTrusted(sched, way, at('鹿角山'), t('17:45')), true);
});

test('every live time the one bus has, from 17:30, is taken: no stop left to the timetable', () => {
  const now = t('17:30') + 23_000;
  for (const r of F('eta.json')) {
    if (r.StopStatus !== 0) continue;
    const k = way.stops.findIndex(s => s.uid === r.StopUID);
    assert.equal(liveTrusted(sched, way, k, now + r.EstimateTime * 1000), true, way.stops[k].name);
  }
});

test('a stop without a live time between two of the same bus’s is no bus', () => {
  const v = sec => ({ status: 0, sec, more: [] });
  // 鹿角山 17, 月牙廠 18, 蘆花 20, 青瓷 —, 青瓷國小 —, 高鐵月港站 28, 示範南路口 34.
  const lives = [v(1020), v(1080), v(1200), null, null, v(1680), v(2040)];
  assert.deepEqual(lives.map((_, k) => busBetween(lives, k)), [false, false, false, false, false, false, false]);
  // A bus TDX doesn't time at the stop before (尚未發車) but sooner than the one behind it: between.
  const two = [v(1500), { status: 1, sec: null }, v(200)];
  assert.deepEqual(two.map((_, k) => busBetween(two, k)), [false, false, true]);
  // And at a stop: on its dot past a gap only when it's another bus.
  assert.equal(busAt([v(10), null, v(40)], 2), false);
  assert.equal(busAt([v(900), null, v(40)], 2), true);
});

test('收班 only when no stop has a run still to come today (the owner 18:32)', async () => {
  const { doneToday } = await import('../public/lib/bus-ui.mjs');
  // The day's last run left 雲谷醫院 at 18:00: its first stop is done, 月牙廠's 18:45 isn't.
  assert.equal(doneToday(sched, way, [], t('18:30')), false);
  // A bus still on its way: not done.
  assert.equal(doneToday(sched, way, [{ status: 0, sec: 300 }], t('20:30')), false);
  // Every stop's last run gone, no bus: done.
  assert.equal(doneToday(sched, way, [], t('20:30')), true);
  // Before the day's first run: not done.
  assert.equal(doneToday(sched, way, [], t('05:00')), false);
});
