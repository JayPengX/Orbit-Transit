// 公車站牌's sheet reads like the family's lists (Jay 2026-12-11: "too much text, ugly"): each
// pinned stop two short lines, its route then where it's ridden; no bin on every row (a quiet ✕,
// 復原 after); a group's name a label over its card; 新增群組 a row like 釘選地點. In a real page
// (Chromium), the app's and the kit's styles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {}
const app = new URL('../public/', import.meta.url);
const kit = new URL('../.kit/', import.meta.url);
const TYPES = { mjs: 'text/javascript', js: 'text/javascript', css: 'text/css', json: 'application/json' };
const PAGE = '<!doctype html><html lang="zh-Hant" data-app="transit" data-look="native" data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/kit/orbit.css"><link rel="stylesheet" href="/app/transit.css"><script type="importmap">{"imports":{"#kit/":"/kit/"}}</script></head><body></body></html>';

test('公車站牌: two short lines a stop, a quiet ✕, the group a label, 新增群組 a row', { skip: !chromium && 'no browser here' }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-TW' });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
      const [, root, rest] = /^\/(app|kit)\/(.*)$/.exec(url.pathname) || [];
      const file = root && new URL(rest, root === 'app' ? app : kit);
      if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
      route.fulfill({ contentType: TYPES[url.pathname.split('.').pop()] || 'text/plain', body: readFileSync(file) });
    });
    await page.goto('http://transit.test/');
    const seen = await page.evaluate(async () => {
      const { useBusCtx, manageSheet } = await import('/app/lib/bus-ui.mjs');
      const stop = (route, name, headsign, off, back) => ({ route, stop: name, headsign, ...(off ? { off: { stop: off } } : {}), back });
      const groups = [{ id: 'g1', name: '常用', items: [stop('快捷8號支', '竹東高中', '竹北火車站', '文興嘉興路', true), stop('快捷8號', '台鐵竹中站', '竹北火車站')] }];
      useBusCtx({ data: { groups }, save() {}, refreshTabs() {}, removed() {}, status() {} });
      manageSheet();
      await new Promise(r => setTimeout(r, 600));
      const d = document.querySelector('dialog.q-sheet[open]');
      const rows = [...d.querySelectorAll('.ot-order-items > [data-q-key]')];
      return {
        rows: rows.map(r => [r.querySelector('.q-ritem-title')?.textContent.trim(), r.querySelector('small')?.textContent.trim()]),
        bins: d.querySelectorAll('[aria-label="移除"] path[d^="M4.5 7h15"]').length,
        text: d.textContent,
        nameField: (n => n && getComputedStyle(n).backgroundColor)(d.querySelector('.ot-name-in')),
        add: [...d.querySelectorAll('.q-add')].map(b => b.textContent.trim()),
        tall: Math.round(d.getBoundingClientRect().height)
      };
    });
    assert.deepEqual(seen.rows, [['快捷8號支', '竹東高中 → 文興嘉興路'], ['快捷8號', '台鐵竹中站 · 往竹北火車站']]);
    assert.equal(seen.bins, 0, 'no bin on each row');
    assert.ok(!seen.text.includes('回程自動對調'), 'no 回程自動對調');
    assert.equal(seen.nameField, 'rgba(0, 0, 0, 0)', 'the group’s name a label, not a filled box');
    assert.deepEqual(seen.add, ['新增群組']);
    assert.ok(seen.tall < 520, `sized to its rows: ${seen.tall}px`);
  } finally {
    await browser.close();
  }
});
