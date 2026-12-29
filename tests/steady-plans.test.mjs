import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastRound, settled, steadyPlans, samePlanAt } from '../public/lib/steady.mjs';

// Trip results never reshuffle under the person (feedback: "the trip
// flicker … it update the trip in front of me which is bad"; "the first show
// is the final result"): the plans card and 交通's trip cards wait for the
// whole plan (a cap past which the first round shows), and any ways found
// after that are merged in place (steady.mjs).

const T = Date.parse('2026-11-06T08:00:00+08:00');
const bus = (name, dep, min, extra = {}) => ({
  dep,
  arr: dep + min * 60_000,
  legs: [{ mode: 'bus', short: name, name, dep, arr: dep + min * 60_000, from: { name: 'A' }, to: { name: 'B' } }],
  lead: true,
  top: false,
  weak: false,
  tags: [],
  score: min,
  times: [],
  ...extra
});

test('a way shown keeps its place, rank and 推薦; only its times change', () => {
  const shown = [bus('7302', T + 5 * 60_000, 30, { top: true, score: 30, tags: ['推薦'] }), bus('182', T + 8 * 60_000, 35, { top: true, score: 35, tags: ['最快抵達'] })];
  // The second round ranks 182 first now, and its 7302 leaves 2 minutes later, live.
  const fresh = [bus('182', T + 8 * 60_000, 33, { top: true, score: 20, tags: ['推薦', '最快抵達'] }), bus('7302', T + 7 * 60_000, 30, { top: true, score: 31, tags: ['即時'] })];
  const out = steadyPlans(shown, fresh);
  const by = n => out.find(p => p.legs[0].short === n);
  assert.deepEqual(by('7302').tags, ['推薦', '即時']);
  assert.equal(by('7302').score, 30);
  assert.equal(by('7302').dep, T + 7 * 60_000, 'its new time');
  assert.deepEqual(by('182').tags, ['最快抵達']);
  assert.equal(by('182').score, 35);
  // As a card sorts them (score), the order is what was shown.
  assert.deepEqual([...out].filter(p => p.top).sort((a, b) => a.score - b.score).map(p => p.legs[0].short), ['7302', '182']);
});

test('a new way comes in quietly at the end: never 推薦, never on top', () => {
  const shown = [bus('7302', T, 30, { top: true, score: 30, tags: ['推薦'] })];
  const fresh = [bus('晨光9號', T, 15, { top: true, score: 15, tags: ['推薦', '最快抵達'] }), bus('7302', T, 30, { top: true, score: 30 })];
  const out = steadyPlans(shown, fresh);
  const n = out.find(p => p.legs[0].short === '晨光9號');
  assert.equal(n.top, false);
  assert.ok(n.score > 30);
  assert.ok(!n.tags.includes('推薦'));
  assert.equal(out.filter(p => p.tags.includes('推薦')).length, 1);
});

test('a way shown that the new round set aside stays shown', () => {
  const shown = [bus('7302', T, 30, { top: true, score: 30, tags: ['推薦'] })];
  const fresh = [bus('7302', T, 30, { top: false, weak: true, score: 80 })];
  const out = steadyPlans(shown, fresh);
  assert.equal(out[0].weak, false);
  assert.equal(out[0].top, true);
});

test('nothing found again keeps what is shown; the list\'s indexes stay', () => {
  const shown = [bus('7302', T, 30, { top: true })];
  assert.equal(steadyPlans(shown, []), shown);
  assert.equal(steadyPlans(shown, null), shown);
  const fresh = [bus('7302', T, 30, { times: [0, 1] }), bus('7302', T + 20 * 60_000, 30, { lead: false, times: null })];
  const out = steadyPlans(shown, fresh);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].times, [0, 1]);
  assert.equal(out[1], fresh[1], 'a departure (not a way) is passed as is');
});

test('the open way is found again by its lines, its time moved', () => {
  const open = bus('7302', T + 5 * 60_000, 30);
  const list = [bus('182', T, 20), bus('7302', T + 8 * 60_000, 30), bus('7302', T + 40 * 60_000, 30, { lead: false })];
  assert.equal(samePlanAt(list, open), 1);
  assert.equal(samePlanAt([bus('182', T, 20)], open), -1);
});


// (12-29: one slow feed held every other bus out of the first list; the same search again showed them.)
test('what a slow feed kept back comes as a round of its own, never holding the rest', async () => {
  const slow = { plans: [{ id: 3 }] };
  const second = { plans: [{ id: 2 }], later: new Promise(r => setTimeout(r, 60, slow)) };
  const first = { plans: [{ id: 1 }], later: Promise.resolve(second) };
  const got = await settled(first, 20);
  assert.deepEqual(got.plans, second.plans);
  assert.equal(await got.pending, slow);
  assert.equal(await lastRound(first), slow);
  assert.equal(await lastRound({ plans: [], later: Promise.resolve({ plans: [] }) }), null);
  assert.equal(await lastRound({ plans: [] }), null);
});
