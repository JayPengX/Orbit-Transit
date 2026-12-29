// Transit's pages in the family's look: the kit's classes (q-page-head,
// q-hero-card, q-tile, q-rowcard, q-tag, q-rail), written as strings since
// the tabs draw their pages whole.

import { e, hm, shown } from './util.mjs';
import { icon, bikeMark } from './ui.mjs';
import { effectLabel, oneEach } from './service.mjs';
import { W } from '#kit/lang.mjs';
import * as kitUI from '#kit/ui.mjs';

// One colour per way of moving, the same on the map, in a plan's legs and here.
export const PLACE_COLOR = { home: '#ff9500', work: '#6155f5', school: '#0a84ff', pin: '#ff383c', star: '#f5b301' };
export const COLOR = { bus: '#22c55e', tra: '#0ea5e9', hsr: '#f97316', metro: '#3b82f6', bike: '#f5b301', walk: '#8e8e93', route: '#6155f5', place: '#ff383c' };

// A colour tile holding one of the app's glyphs (ui.mjs icon names), or a word (`word`).
export const tile = (glyph, color = '', size = '', word = false) => `<span class="q-tile${size ? ` ${size}` : ''}"${color ? ` style="--t:${color}"` : ''} aria-hidden="true">${word ? e(glyph) : icon(glyph)}</span>`;
// One of a card's choices (a stop, a departure, a way, a dock): its tile, its name, a line, a value at
// its end, and a tick on the one it is now. `attrs`: its data-…, as html.
export const pickRow = ({ attrs = '', mark = '', title = '', small = '', value = '', on = false }) =>
  `<button class="q-ritem ot-pick${on ? ' on' : ''}" type="button" ${attrs}${on ? ' aria-current="true"' : ''}>${mark}<span class="q-ritem-text"><span class="q-ritem-title">${e(title)}</span>${small ? `<small>${e(small)}</small>` : ''}</span>${value ? `<span class="q-ritem-value">${e(value)}</span>` : ''}${on ? icon('check') : ''}</button>`;
// A brand's own logo as a tile, on a white plate: TPASS 行政院通勤月票 (its wordmark from
// tpass.tw) and YouBike (its smile-and-bike wordmark from youbike.com.tw).
const logoTile = (name, size = '') => `<span class="q-tile ot-logo${size ? ` ${size}` : ''}" aria-hidden="true"><img src="./img/${name}.png" alt="" width="40" height="40" decoding="async"></span>`;
export const tpassTile = () => logoTile('tpass');
export const bikeTile = (size = '') => logoTile('youbike', size);
export { bikeMark };
export const tag = (text, tone = '') => `<span class="q-tag${tone ? ` ${tone}` : ''}">${e(text)}</span>`;
// A section: its 20px title, an optional button on the right (`more`: html), its body.
export const section = (title, body, more = '') => `<section class="q-section ot-sec"><div class="q-section-head"><h2>${e(title)}</h2>${more}</div>${body}</section>`;
export const rowCard = rows => `<div class="q-rowcard">${rows}</div>`;

// A countdown to a time: minutes big, 現在 when it's now, the clock beyond an hour.
// `data-at` is what `tick` reads, so it stays true between reads.
export function count(at, { floor = false, now = Date.now() } = {}) {
  const raw = (at - now) / 60_000;
  const m = floor ? Math.floor(raw + 0.05) : Math.round(raw);
  if (m >= 60) return `<span>${e(hm(at))}</span>`;
  if (m <= 0) return `<span>${W('現在', 'Now')}</span>`;
  return `<span>${m}</span><small>${W('分', 'min')}</small>`;
}
export const countHtml = (at, { floor = false, cls = 'q-hc-big' } = {}) => `<strong class="${cls} ot-count" data-at="${at}"${floor ? ' data-floor="1"' : ''}>${count(at, { floor })}</strong>`;
export function tick(box) {
  for (const el of box?.querySelectorAll('[data-at]') || []) {
    const html = count(Number(el.dataset.at), { floor: Boolean(el.dataset.floor) });
    if (el.innerHTML !== html) el.innerHTML = html;
  }
}

// The page's one card, on the app's colour (or `color`): { eyebrow, glyph,
// big (html), title, sub, tags: [html], body (html), actions: [{ label,
// attrs, ghost }], attrs (the whole card a button), color }.
export function hero({ eyebrow = '', glyph = '', big = '', title = '', sub = '', tags = [], body = '', actions = [], attrs = '', color = '' }) {
  // (Its words white or near-black as the colour needs, the kit's heroStyle.)
  const style = color ? ` style="${kitUI.heroStyle?.(color) || `--q-hc-b:${color}`}"` : '';
  const tagHtml = tags.filter(Boolean).join('');
  const inner = `${eyebrow || glyph ? `<span class="q-hc-eyebrow">${glyph ? icon(glyph) : ''}<span>${e(eyebrow)}</span></span>` : ''}${big}${title ? `<strong class="q-hc-title">${e(title)}</strong>` : ''}${sub ? `<p class="q-hc-sub">${e(sub)}</p>` : ''}${tagHtml ? `<span class="q-tags ot-hc-tags">${tagHtml}</span>` : ''}${body}${actions.length ? `<div class="q-hc-row">${actions.map(a => `<button class="q-hc-btn${a.ghost ? ' ghost' : ''}" type="button" ${a.attrs}>${a.label}</button>`).join('')}</div>` : ''}`;
  return attrs ? `<button class="q-hero-card q-press ot-hero" type="button" ${attrs}${style}>${inner}</button>` : `<div class="q-hero-card ot-hero"${style}>${inner}</div>`;
}

// The page's answer on its card (the kit's .q-focus): a quiet label, the
// countdown at the focal size, the line under it, the facts as grey text (`facts`:
// plain strings; `live`: a word in the live colour; `warn`: the one exception, a
// tag), `body` (html), then the buttons. `attrs`: the whole block a button.
// (`lead`: the title and its facts sit under the eyebrow, above the big part: a
// YouBike station's name and distance head its three numbers.)
export function focus({ eyebrow = '', big = '', title = '', sub = '', facts = [], live = false, warn = '', body = '', actions = [], attrs = '', lead = false }) {
  const line = [live ? `<span class="ot-now">${W('即時', 'Live')}</span>` : '', ...facts.filter(Boolean).map(e)].filter(Boolean).join(' · ');
  const head = `${title ? `<strong class="ot-focus-title">${e(shown(title))}</strong>` : ''}${sub ? `<span class="q-focus-sub">${e(sub)}</span>` : ''}${line || warn ? `<span class="q-focus-sub ot-focus-facts">${line}${warn ? `${line ? ' ' : ''}${tag(warn, 'red')}` : ''}</span>` : ''}`;
  const inner = `${eyebrow ? `<span class="q-focus-label">${e(eyebrow)}</span>` : ''}${lead ? `<span class="ot-focus-lead">${head}</span>${big}` : `${big}${head}`}${body}${actions.length ? `<div class="ot-focus-acts">${actions.map(a => `<button class="q-btn${a.primary ? ' primary' : ' tinted'}" type="button" ${a.attrs}>${a.label}</button>`).join('')}</div>` : ''}`;
  return attrs ? `<button class="q-focus q-press ot-focus" type="button" ${attrs}>${inner}</button>` : `<section class="q-focus ot-focus">${inner}</section>`;
}

// 偏好電輔車 (交通's 偏好): a station's 電輔車 counted first on its cards (the app hands
// the person's choice in; off, the regular bikes first as always).
let eFirst = () => false;
export const useEbikeFirst = fn => (eFirst = fn);
export const ebikeFirst = () => eFirst() === true;

// A YouBike station's bikes on its graphite card: 一般, 電輔車 and 空位 as three
// columns apart (a small label over its number), hairlines between; a 0 dimmed.
export const bikeStats = s => {
  const col = (label, n, cls = '') => `<div class="ot-bstat${cls}${n ? '' : ' zero'}"><small>${label}</small><b class="num">${n}</b></div>`;
  const reg = col(`${icon('bike')}${W('一般', 'Regular')}`, s.bikes || 0);
  const ev = col(`${icon('bolt')}${W('電輔車', 'E-bikes')}`, s.ebike || 0);
  // (A closed station's counts greyed: there, but nothing to take or return.)
  return `<div class="ot-bstats${s.ok === false ? ' off' : ''}">${ebikeFirst() ? ev + reg : reg + ev}${col(`${icon('dock')}${W('空位', 'Docks')}`, s.ret || 0, ' dock')}</div>`;
};

// Nothing here: the kit's empty state.
export const emptyNote = title => kitUI.emptyHtml({ title });
// A non-first tab's large title (the kit's navTitle): { line } of facts under it, { act } its one button.
export const navTitle = (title, o) => kitUI.navTitleHtml(title, o);

// What isn't running today (service.mjs summarize): a row each, opened in
// place for the operator's own words. Nothing when nothing's off.
export const noticesHtml = items =>
  items?.length
    ? `<div class="q-rowcard ot-notices">${items
        .map(
          n => `<details class="ot-notice${n.stop ? ' stop' : ''}"><summary class="q-ritem">${n.kind === 'bike' ? bikeTile('sm') : tile(n.kind === 'metro' && n.sys === 'TRTCMG' ? 'gondola' : n.kind, COLOR[n.kind] || COLOR.route, 'sm')}<span class="q-ritem-text"><span class="q-ritem-title"${/[\u3400-\u9fff]/.test(n.title) ? ' lang="zh-Hant"' : ''}>${e(n.title)}</span><small>${e(n.sum)}</small></span></summary>${n.said?.length ? `<div class="ot-notice-body">${saidRows(n.said)}</div>` : n.lines.length ? `<div class="ot-notice-body">${n.lines.map(t => `<p>${e(t)}</p>`).join('')}</div>` : ''}</details>`
        )
        .join('')}</div>`
    : '';
// (An operator's notice is written in Chinese only: marked so, as it stays in English too.)
// Notices as rows: their two words and first line, the whole notice a tap away.
const firstLine = t => String(t || '').split('\n').find(x => x.trim()) || '';
// (`open`: each shown whole, in the notice's own sheet.)
export const saidRows = (list, { open = false } = {}) => `<div class="ot-said">${oneEach(list).map(n => `<details${open ? ' open' : ''} class="ot-said-row${n.effect === 'off' || n.effect === 'part' ? ' off' : ''}"><summary><b>${e(effectLabel(n.effect))}</b><span>${e(firstLine(n.title))}</span></summary><p>${e(n.text)}</p>${Number.isFinite(n.to) ? `<p class="ot-said-until">${e(W(`公告到 ${untilDay(n.to)} 為止`, `Until ${untilDay(n.to)}`))}</p>` : ''}</details>`).join('')}</div>`;
// (A notice's end, as the operator filed it (TDX's EndTime): its text often doesn't say, feedback.)
const untilDay = ms => { const d = new Date(ms + 8 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

// A trip's own icon (feedback: never its bus's badge, or it reads as a pinned bus): the
// saved place it ends at (家, 學校, 公司), else what its name says (回家 and 放學 home, 上學
// school, 上班 work), else a day's trip a calendar, else a route. A place's tile, not a line's badge.
const KEPT = ['home', 'school', 'work'];
export const tripIconKey = (name = '', place = null, dated = false) =>
  KEPT.includes(place?.icon)
    ? place.icon
    : /家|放學|下班|home/i.test(name)
      ? 'home'
      : /學|校|課|補習|school|class/i.test(name)
        ? 'school'
        : /班|公司|工作|work|office/i.test(name)
          ? 'work'
          : place?.icon || (dated ? 'calendar' : 'route');
export const tripTile = (name, place, dated = false, size = '') => {
  const k = tripIconKey(name, place, dated);
  return tile(k, PLACE_COLOR[k] || COLOR.route, size);
};
