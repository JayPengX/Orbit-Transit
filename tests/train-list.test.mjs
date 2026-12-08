import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 查時刻's trains (Jay 2026-11-10: "Clicking on train jump the UI and some show
// 準點 some doesn't").
const src = readFileSync(new URL('../public/lib/tab-train.mjs', import.meta.url), 'utf8');

// Only trains on their way are on 台鐵's live board: the rest said nothing.
test('every 台鐵 train today says 準點, late or 未發車', async () => {
  const at = 1_000_000;
  const tra = (no, start) => ({ sys: 'tra', no, stops: [{ dep: start }, { dep: start + 600_000 }] });
  const delays = new Map([['1218', 2], ['2194', 0]]);
  const { trainNow } = await import('../public/lib/tab-train.mjs').catch(() => ({}));
  // (The module needs a page; its rule read from its source when it can't load.)
  const now = trainNow || new Function(`return ${src.slice(src.indexOf('function trainNow('), src.indexOf('\n}\n', src.indexOf('function trainNow(')) + 2)}`)();
  assert.equal(now(tra('1218', at - 60_000), delays, true, at), 2);
  assert.equal(now(tra('2194', at - 60_000), delays, true, at), 0);
  assert.equal(now(tra('1228', at + 60_000), delays, true, at), 'wait');
  // Past its start and not on the board yet, 高鐵 (no board), another day: nobody can say.
  assert.equal(now(tra('1230', at - 60_000), delays, true, at), null);
  assert.equal(now({ ...tra('0805', at + 60_000), sys: 'hsr' }, delays, true, at), null);
  assert.equal(now(tra('1228', at + 60_000), delays, false, at), null);
});
