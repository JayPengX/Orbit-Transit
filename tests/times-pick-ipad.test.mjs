// 查時刻 on an iPad: the view picked is the only one shown (Jay 2026-12-10:
// "only work once then it's stuck on train"). A wide screen lays 火車's
// trains found, and 公車's routes found, beside the search as a grid, and
// that grid beat the panel's [hidden]: once trains were found, 火車 stayed
// on under 公車 or 捷運. Checked in a real page (Chromium) where one is here,
// with the app's own styles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const css = readFileSync(new URL('../public/transit.css', import.meta.url), 'utf8');
let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {}

test('an iPad’s 查時刻: trains and routes found, each view shown only while picked', { skip: !chromium && 'no browser here' }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
    await page.setContent(`<html class="q-wide"><style>${css}</style><body><div id="panel-times"><div class="ot-page">
      <nav id="times-seg" class="q-seg ot-times-seg"></nav>
      <div id="panel-train"><div class="ot-tq-side">問</div><div id="t-results"><p>車次</p></div></div>
      <div id="times-bus"><div id="tb-list"><p>路線</p></div></div>
      <div id="panel-metro"><p>地圖</p></div></div></div></body></html>`);
    const shown = () => page.evaluate(() => ['panel-train', 'times-bus', 'panel-metro'].filter(id => document.getElementById(id).offsetHeight > 0));
    for (const pick of ['panel-train', 'times-bus', 'panel-metro']) {
      await page.evaluate(pick => ['panel-train', 'times-bus', 'panel-metro'].forEach(id => (document.getElementById(id).hidden = id !== pick)), pick);
      assert.deepEqual(await shown(), [pick], `${pick} picked: only it`);
    }
  } finally {
    await browser.close();
  }
});
