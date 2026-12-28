// 查時刻's 全部 / 台鐵 / 高鐵 slides on every pick (feedback 12-28: it sometimes jumped). A tap
// redraws the page twice (the search's loading, then its trains): the control is never taken out
// of the page by a redraw, so its thumb always has a place to slide from and is never cut
// mid-slide. Played in a real page (Chromium) where one is here, with tab-train.mjs's own paintPanel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const src = readFileSync(new URL('../public/lib/tab-train.mjs', import.meta.url), 'utf8');
const from = src.indexOf('function paintPanel(');
const fn = src.slice(from, src.indexOf('\n}\n', from) + 2);
let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {}

test('a redraw of 火車 keeps 全部 / 台鐵 / 高鐵 in the page, its choice moved', { skip: !chromium && 'no browser here' }, async () => {
  assert.ok(from > 0, 'paintPanel is in tab-train.mjs');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const out = await page.evaluate(fn => {
      const state = { mode: 'all' };
      const paintPanel = new Function('state', `${fn}; return paintPanel;`)(state);
      const html = (mode, n) => `<button class="bar">查車次</button><div class="ot-tq-days"></div><div class="ot-tq-side"><section class="ot-tq"><div class="ot-tq-pair">新的 ${n}</div><div class="ot-tq-when"><label class="ot-tq-pill">現在 ${n}</label><div class="q-seg ot-tq-sys">${['all', 'tra', 'hsr'].map(k => `<button data-mode="${k}" aria-pressed="${k === mode}">${k}</button>`).join('')}</div></div></section><div id="t-notices">${n}</div></div><div id="t-results">班次 ${n}</div>`;
      const panel = document.createElement('div');
      document.body.append(panel);
      const draw = n => {
        const t = document.createElement('template');
        t.innerHTML = html(state.mode, n);
        paintPanel(panel, t.content);
      };
      draw(1);
      const seg = panel.querySelector('.ot-tq-sys');
      let left = 0;
      new MutationObserver(list => list.forEach(m => m.removedNodes.forEach(n => (n === seg || n.contains?.(seg)) && left++))).observe(document.body, { childList: true, subtree: true });
      state.mode = 'tra';
      draw(2);
      draw(3);
      return new Promise(r =>
        setTimeout(() =>
          r({
            same: panel.querySelector('.ot-tq-sys') === seg,
            left,
            pressed: [...seg.children].map(b => b.getAttribute('aria-pressed')).join(),
            fresh: [panel.querySelector('#t-results').textContent, panel.querySelector('.ot-tq-pair').textContent, panel.querySelector('.ot-tq-pill').textContent].join('|'),
            order: [...panel.children].map(c => c.className || c.id).join(),
            segs: panel.querySelectorAll('.ot-tq-sys').length
          })
        )
      );
    }, fn);
    assert.equal(out.same, true, 'the same control as before');
    assert.equal(out.left, 0, 'never taken out of the page');
    assert.equal(out.pressed, 'false,true,false', 'its choice moved to 台鐵');
    assert.equal(out.fresh, '班次 3|新的 3|現在 3', 'everything around it drawn anew');
    assert.equal(out.order, 'bar,ot-tq-days,ot-tq-side,t-results');
    assert.equal(out.segs, 1);
  } finally {
    await browser.close();
  }
});
