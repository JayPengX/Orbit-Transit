// Orbit's own look for Transit (feedback; Orbit-Core DESIGN §11): on for
// every page, 交通 one board whose every trip row says when (or why not), and a
// route's stop list drawn at its own size (the red 進站中 pill and the big red
// bus stood out of proportion and were hard to read).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const css = read('transit.css');
const rule = sel => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? null;

test('交通: a trip row with no ride says why, never nothing (read failed, being read, none now, not read yet)', async () => {
  const { tripWhy } = await import('../public/lib/tab-go.mjs');
  assert.equal(tripWhy({ error: '讀不到', plans: [] }), '讀不到');
  assert.equal(tripWhy({ loading: true, plans: [] }), '找班次…');
  assert.equal(tripWhy({ plans: [] }), '現在沒有班次');
  assert.equal(tripWhy(undefined), '點一下找班次');
  // (A failed re-read over rides already read is not a reason: those rides show.)
  assert.notEqual(tripWhy({ error: '讀不到', plans: [{}] }), '讀不到');
});

test('交通: a trip row with a ride says when to leave (whenHtml), on the badge of its first line', async () => {
  const { boardRow, whenHtml } = await import('../public/lib/board.mjs');
  const row = boardRow({ no: '182', color: '#2f9e44', main: '上學', note: '08:20 到', when: whenHtml(Date.now() + 5 * 60_000, '出發', true) });
  assert.match(row, /class="ot-strip-eta ob-when live"/);
  assert.match(row, /<small>出發<\/small>/);
  assert.match(row, /style="--line:#2f9e44;--ink:#fff"/);
});

test("a route's stops: 進站中 / 即將進站 at the list's own size, no pill, no red; the bus a dot of the line's green", () => {
  const now = rule('.ot-rs-eta.now');
  const soon = rule('.ot-rs-eta.soon');
  for (const [name, body] of [['now', now], ['soon', soon]]) {
    assert.doesNotMatch(body, /background|font|padding|q-red|animation/, `${name}: colour only, steady`);
  }
  const at = rule('.ot-route-stops li.at .ot-rs-dot');
  const between = rule('.ot-rs-bus');
  for (const [name, body] of [['on a stop', at], ['between stops', between]]) {
    assert.match(body, /background:\s*var\(--q-green\)/, `${name}: the line's green`);
    assert.doesNotMatch(body, /q-red/, `${name}: not red`);
  }
});


test("a way opened: its ride's colour as a clean deep block; one too light for white words gets none (12-29: olive slabs)", async () => {
  const { wayStyle } = await import('../public/lib/ui.mjs');
  assert.equal(wayStyle(''), '');
  assert.equal(wayStyle('#fde047'), '', 'a yellow line');
  assert.match(wayStyle('#0070bd'), /--pc:#0070bd/);
});
