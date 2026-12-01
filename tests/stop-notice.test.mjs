// Jay 12-01: 1821's notice (取消停靠板橋客運(下客站)) put 停靠異動 on every stop of the route: only the
// stop it names; and the notice says when it ends where the operator filed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stopNamed } from '../public/lib/bus.mjs';

const n = { effect: 'stops', title: '1821停靠異動', text: '為配合新北市政府舉行「2026新北歡樂耶誕城」活動期間，本公司行經板橋地區【1820】、【1821】、【1851】、【1852】路線取消停靠板橋客運(下客站)' };

test('a stop change is on the stop it names only', () => {
  assert.equal(stopNamed([n], '板橋客運(下客站)'), true);
  assert.equal(stopNamed([n], '板橋客運站'), true);
  assert.equal(stopNamed([n], '竹東高中'), false);
  assert.equal(stopNamed([n], '東寧路'), false);
});

test("a notice's end date is said", () => {
  assert.match(readFileSync(new URL('../public/lib/look.mjs', import.meta.url), 'utf8'), /公告到 \$\{untilDay\(n\.to\)\} 為止/);
});
