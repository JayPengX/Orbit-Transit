// Shared UI: sheets, the transport icons, a plan's legs as chips.

import { e, minsText, hm, rides, shown } from './util.mjs';
import { metroColor } from './metro.mjs';
import * as kitUI from '#kit/ui.mjs';
import * as kitBrand from '#kit/brand.mjs';
import * as kit from '#kit/orbit.mjs';

import { W, en } from '#kit/lang.mjs';

// A railway station's name as shown: 高鐵 before an HSR station's.
export const stationLabel = s => (!s ? '' : s.sys === 'hsr' ? W(`高鐵${s.name}`, `HSR ${s.en || shown(s.name)}`) : (en && s.en) || shown(s.name));
// A modal sheet (the kit's look): closed by its ✕, a tap on the page
// behind or Escape, sliding down as every app's sheets do; `d.shut()`
// closes it the same way and `d.onclosed` runs once after. A page of its own
// (a route, a place, a station) stands beside the list on a wide screen; over
// the map, which needs its width, it's a sheet as ever.
const OWN_PAGE = /ot-(route|place)-sheet|mm-sheet/;
export function sheet(html, cls = '') {
  const box = document.createElement('template');
  box.innerHTML = html;
  const first = box.content.firstElementChild;
  const simple = first?.classList.contains('q-sheet-head') && !first.querySelector('.ot-sheet-sub') && first.children.length === 2 ? first.querySelector('h2') : null;
  const title = simple && !simple.children.length ? simple.textContent : '';
  if (title) first.remove();
  // The kit's sheet: ✕, Esc, a tap outside and a drag down close it. A plain title becomes its head; a head with a tile or a sub-line stays as written.
  const k = kitUI.sheet({ title, body: [...box.content.childNodes], cls: `ot-sheet ${cls}`, beside: OWN_PAGE.test(cls) && document.getElementById('panel-map')?.hidden !== false, closeLabel: W('關閉', 'Close'), onClose: () => d.onclosed?.() });
  const d = k.el;
  if (!title) k.head.remove();
  d.shut = () => k.close();
  d.addEventListener('click', ev => ev.target.closest('[data-act="close"]') && d.shut());
  return d;
}
// A sheet's head: its title (html), a small line under it, a colour tile before it (`lead`, html).
// Just a title: centred between the ✕ and a spacer, as the kit's sheets (iOS's).
const closeBtn = () => `<button class="q-close" type="button" data-act="close" data-q-close aria-label="${W('關閉', 'Close')}">✕</button>`;
export const sheetHead = (title, sub = '', lead = '') =>
  !lead && !sub ? `<div class="q-sheet-head"><span></span><h2>${title}</h2>${closeBtn()}</div>` : `<div class="q-sheet-head${lead ? ' ot-sheet-tile' : ''}">${lead}<div><h2>${title}</h2>${sub ? `<p class="ot-sheet-sub">${sub}</p>` : ''}</div>${closeBtn()}</div>`;

// 24×24 stroked icons, one per way of moving.
const I = {
  walk: '<circle cx="13.5" cy="4.3" r="1.9" fill="currentColor" stroke="none"/><path d="M12.6 8.2 11 14.2l-2.6 6.3M11 14.2l2.8 2.6.9 3.7M7.5 12l2.2-3.3 2.9-.5 2.1 3 2.8 1"/>',
  // Where a YouBike goes back: a parking sign's P, centred in its square.
  dock: '<rect x="3" y="3" width="18" height="18" rx="4.5"/><path d="M9 16.5v-9h3a2.75 2.75 0 0 1 0 5.5H9"/>',
  bike: '<circle cx="6" cy="16.5" r="3.5"/><circle cx="18" cy="16.5" r="3.5"/><path d="M6 16.5l4-8h5l3 8M10 8.5L12.5 16.5h-6.5M14 5.5h2.5"/>',
  bus: '<rect x="4.5" y="3.5" width="15" height="15" rx="3"/><path d="M4.5 11h15M8 18.5V21M16 18.5V21"/><circle cx="8" cy="15" r=".6"/><circle cx="16" cy="15" r=".6"/>',
  metro: '<rect x="5.5" y="3" width="13" height="15" rx="4"/><path d="M5.5 11.5h13M9 21l1.5-3M15 21l-1.5-3"/><circle cx="9" cy="14.8" r=".6"/><circle cx="15" cy="14.8" r=".6"/>',
  lightrail: '<rect x="5.5" y="6" width="13" height="12" rx="3"/><path d="M9 3h6M12 3v3M5.5 12h13M8.5 21l1.5-3M15.5 21L14 18"/>',
  tra: '<rect x="6" y="3" width="12" height="15" rx="3"/><path d="M6 10.5h12M12 3v7.5M8.5 21l1.5-3M15.5 21L14 18"/><circle cx="9" cy="14.5" r=".6"/><circle cx="15" cy="14.5" r=".6"/>',
  hsr: '<path d="M3.5 15.5c2-6 6.5-9.5 13-9.5h3.5v9.5z"/><path d="M3.5 15.5h16.5M8 20.5h9M12 6.3v9.2"/>',
  ferry: '<path d="M3 15.5l2.2 4h13.6l2.2-4zM6 15.5V10h12v5.5M9.5 10V6.5h5V10"/><path d="M2.5 21.5c2 0 2-.8 4-.8s2 .8 4 .8 2-.8 4-.8 2 .8 4 .8"/>',
  gondola: '<path d="M3 4l18 4M12 6v4"/><rect x="6.5" y="10" width="11" height="9" rx="2"/><path d="M6.5 14h11"/>',
  rail: '<rect x="6" y="3" width="12" height="15" rx="3"/><path d="M6 10.5h12M8.5 21l1.5-3M15.5 21L14 18"/>',
  car: '<path d="M4 16.5V12l2-5h12l2 5v4.5zM4 12h16"/><circle cx="7.5" cy="16.5" r="1.6"/><circle cx="16.5" cy="16.5" r="1.6"/>',
  plane: '<path d="M10.5 20.5l1.5-1 1.5 1V16l7-3v-2l-7 1.5V5a1.5 1.5 0 0 0-3 0v7.5L3.5 11v2l7 3z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
  more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
  locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  layers: '<path d="M12 3.5l9 4.8-9 4.8-9-4.8z"/><path d="M3 12.5l9 4.8 9-4.8M3 16.7l9 4.8 9-4.8"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/>',
  swap: '<path d="M7 4v15M3.5 7.5L7 4l3.5 3.5M17 20V5M13.5 16.5L17 20l3.5-3.5"/>',
  route: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6h6.5a3.5 3.5 0 0 1 0 7H9a3.5 3.5 0 0 0 0 7h6.5"/>',
  star: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  // Full screen, and back.
  expand: '<path d="M4.5 9.5v-5h5M19.5 9.5v-5h-5M4.5 14.5v5h5M19.5 14.5v5h-5"/>',
  shrink: '<path d="M9.5 4.5v5h-5M14.5 4.5v5h5M9.5 19.5v-5h-5M14.5 19.5v-5h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  bolt: '<path d="M13 2.5L5.5 13.5H11l-1 8 7.5-11H12z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  home: '<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  work: '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 13h17M10.5 13v1.5h3V13"/>',
  school: '<path d="m12 4.5 9 4.5-9 4.5L3 9zM7 11.5v4.2c0 1.2 2.2 2.3 5 2.3s5-1.1 5-2.3v-4.2M21 9v5"/>',
  live: '<circle cx="12" cy="12" r="2.3"/><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8"/>',
  // (The kit's own ticket: one drawing for the idea.)
  // A globe: a website (高鐵訂票's 網站).
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>',
  ticket: kit.ICONS.ticket
};
// YouBike's wordmark alone, inline where a bike glyph stood (a plan's bike leg, a station's card).
// The map keeps its bike glyph (feedback: YouBike is the only bike, the map needs no logo).
export const bikeMark = () => '<img class="ot-yb" src="./img/youbike-word.png" alt="" width="38" height="12" decoding="async">';
export const icon = (name, cls = '') => `<svg class="ot-i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || I.rail}</svg>`;

export const MODE_NAME = en
  ? { walk: 'Walk', bike: 'YouBike', bus: 'Bus', metro: 'Metro', lightrail: 'Light rail', tra: 'TRA', hsr: 'HSR', ferry: 'Ferry', gondola: 'Gondola', car: 'Taxi', plane: 'Flight', rail: 'Rail' }
  : { walk: '步行', bike: 'YouBike', bus: '公車', metro: '捷運', lightrail: '輕軌', tra: '台鐵', hsr: '高鐵', ferry: '渡輪', gondola: '纜車', car: '計程車', plane: '飛機', rail: '鐵路' };
// A plan's tags (kept in Chinese: the code compares them) as shown.
const TAG_EN = { 推薦: 'Best', 最快抵達: 'Fastest', 最少轉乘: 'Fewest changes', 最少步行: 'Least walking', 電輔車: 'E-bike', 即時: 'Live', 最早抵達: 'Earliest', 車程最短: 'Shortest', 直達: 'Direct', '全程 YouBike': 'All YouBike', 騎車: 'Ride', 步行: 'Walk' };
export const tagText = t => (en ? TAG_EN[t] || t : t);
// TRA's train kinds in English (their own names, as on the board).
const TRAIN_EN = [[/區間快/, 'Fast Local'], [/區間/, 'Local'], [/自強/, 'Tze‑Chiang'], [/莒光/, 'Chu‑Kuang'], [/復興/, 'Fu‑Hsing'], [/普悠瑪/, 'Puyuma'], [/太魯閣/, 'Taroko'], [/新自強|EMU3000/, 'EMU3000'], [/觀光|鳴日/, 'Tourist'], [/普快/, 'Ordinary'], [/高鐵/, 'HSR']];
export const trainKind = s => {
  const t = String(s || '');
  const hit = en && TRAIN_EN.find(([re]) => re.test(t));
  // (TDX's 普悠瑪(普悠瑪): the name once; feedback.)
  return hit ? t.replace(new RegExp(`(${hit[0].source})[號車]?`), hit[1]).replace(/[（(][^）)]*[）)]/g, '').trim() : t.replace(/^([^（(]+)[（(]\1[）)]$/, '$1');
};
// A train by its kind and number, as a row shows it: 「區間 1804」「Local 1804」「高鐵 0612」「HSR 0612」.
// One piece on a narrow row: never broken at its hyphen (Tze‑Chiang, a
// non-breaking one) nor between kind and number (a no-break space).
export const trainName = t => (t.sys === 'hsr' ? W(`高鐵 ${t.no}`, `HSR ${t.no}`) : `${trainKind(t.type)} ${t.no}`);
// A train's colour by its kind, the same on every card, chip and step:
// 自強 (太魯閣, 普悠瑪, EMU3000) red, 莒光 amber, 復興・普快 purple, 區間快 teal,
// 區間 sky, 高鐵 orange. `t`: { sys, code, type } (a code or a name is enough).
const CODE_COLOR = { 1: '#dc2626', 2: '#dc2626', 3: '#dc2626', 11: '#dc2626', 4: '#d97706', 5: '#7c3aed', 7: '#7c3aed', 10: '#0d9488', 6: '#0ea5e9' };
const KIND_COLOR = [[/太魯閣|普悠瑪|自強|3000/, '#dc2626'], [/莒光/, '#d97706'], [/復興|普快/, '#7c3aed'], [/區間快/, '#0d9488'], [/區間/, '#0ea5e9']];
export function trainColor(t = {}) {
  if (t.sys === 'hsr' || t.code === 'hsr') return '#f97316';
  return CODE_COLOR[t.code] || KIND_COLOR.find(([re]) => re.test(String(t.type || t.typeFull || '')))?.[1] || '#0ea5e9';
}
const MODE_COLOR = { walk: '#8a92a3', bike: '#f5b301', bus: '#22c55e', metro: '#3b82f6', lightrail: '#14b8a6', tra: '#0ea5e9', hsr: '#f97316', ferry: '#06b6d4', gondola: '#84cc16', car: '#eab308', plane: '#a78bfa', rail: '#0ea5e9' };
// The text on a colour: white, or near-black on a light one (環狀線's yellow).
// A line's colour deepened in its own hue just far enough for white words over it (the kit's heroColors):
// 5900's bright green chip read at about 2:1 under its white number, and YouBike's amber went olive-brown
// as a card (Jay 12-24, "hard to read"). An older kit without it: the colour as it is, its ink by inkOn.
// Too light for white words (YouBike's amber, 環狀線's yellow): deepened that far it is brown, whatever its
// hue, so it stays itself with near-black words (Jay 12-29: 路線 and its YouBike step were brown slabs).
const tooLight = c => kitBrand.contrast(c, '#ffffff') < 2.25;
export const deepOf = c => (tooLight(c) ? c : kitBrand.heroColors(c)?.b || c);
// The navigation card's band in a step's colour (transit.css --band, --foot).
export const bandStyle = c => (h => (h ? `;--cb:${h.b};--ca:${h.a}` : ''))(kitBrand.heroColors(c));
export const inkOnDeep = c => (tooLight(c) ? kitBrand.INK_ON : '#fff');
// A way's card in its main ride's colour (the kit's hero); a colour too light for one: the app's own.
export const wayStyle = c => (!c || tooLight(c) ? '' : `--pc:${c};${kitUI.heroStyle(c)}`);
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.72 ? '#1c1c1e' : '#fff';
}
// (A metro ride the planner sent without a colour: its line's own, 板南線 blue, 淡水信義線 red.)
export const legColor = l => (l.mode === 'hsr' || (l.mode === 'tra' && (l.train?.code || l.train?.type)) ? trainColor({ sys: l.mode, ...l.train }) : l.color && /^#?[0-9a-f]{6}$/i.test(l.color.replace('#', '')) ? (l.color.startsWith('#') ? l.color : `#${l.color}`) : ((l.mode === 'metro' || l.mode === 'lightrail') && metroColor(`${l.short || ''} ${l.name || ''}`)) || MODE_COLOR[l.mode] || '#94a3b8');

// What a leg is called on its chip: 「區間車」「板南線」「182」「YouBike」.
export function legLabel(l) {
  if (l.mode === 'walk') return minsText(l.dur);
  if (l.mode === 'bike') return l.ebike ? W('電輔車', 'E-bike') : 'YouBike';
  if (l.mode === 'bus') return l.short || l.name || MODE_NAME.bus;
  if (l.mode === 'hsr') return MODE_NAME.hsr;
  // A planner's line (月港-楓林) once the train is known: its kind and number, as on its sign.
  if (l.mode === 'tra' && l.train?.type && l.train?.no && /-/.test(l.short || l.name || '')) return `${trainKind(l.train.type)} ${l.train.no}`;
  return l.short || l.name || MODE_NAME[l.mode];
}
// A plan's legs as a row of chips (the short walks left out).
// A route's departures as times to pick (its bus or train's own time; the
// train's kind too when they differ, 區間 or 自強). `plans`: the list, `idx`:
// which of it, `on`: the one shown; each carries data-* from `attrs(i)`.
export function depChips(plans, idx, on, attrs) {
  if (idx.length < 2) return '';
  // The ride the times differ by (a bus to the station, then a choice of trains: the trains').
  const k = Math.max(0, rides(plans[idx[0]]).findIndex((l, j) => idx.some(i => rides(plans[i])[j]?.dep !== l.dep)));
  const ride = p => rides(p)[k] || rides(p)[0];
  // (A planner's train named by its line, 霧溪-月港, is still a 區間 by its type.)
  const kind = p => (ride(p)?.train ? trainKind(String((/-/.test(ride(p).name || '') && ride(p).train.type) || ride(p).name || '').replace(/[（(].*$/, '').replace(/號.*$/, '').replace(/車$/, '')) : '');
  const mixed = new Set(idx.map(i => kind(plans[i]))).size > 1;
  // Some straight through, some changing trains (雲谷 → 月港, or via 青嵐): which is which.
  const via = p => (rides(p).length > 1 ? W(`${String(rides(p)[0].to?.name || '').replace(/(火車站|車站|站)$/, '')}轉`, `via ${String(rides(p)[0].to?.name || '').replace(/(火車站|車站|站)$/, '')}`) : W('直達', 'direct'));
  const changing = new Set(idx.map(i => rides(plans[i]).length)).size > 1;
  const tag = p => [mixed ? kind(p) : '', changing ? via(p) : ''].filter(Boolean).join('・');
  // One chip for a time shown twice (two ways boarding the same bus): the picked one's, else the first.
  const seen = new Map();
  for (const i of idx) {
    const key = `${hm(ride(plans[i])?.dep ?? plans[i].dep)}|${tag(plans[i])}`;
    if (!seen.has(key) || i === on) seen.set(key, i);
  }
  idx = idx.filter(i => [...seen.values()].includes(i));
  if (idx.length < 2) return '';
  return `<div class="ot-plan-deps" role="group" aria-label="${W('選班次', 'Departures')}"><span class="ot-dep-l">${W('下一班', 'Next')}</span>${idx.map(i => `<button type="button" class="ot-dep${i === on ? ' on' : ''}" ${attrs(i)} aria-pressed="${i === on}">${e(hm(ride(plans[i])?.dep ?? plans[i].dep))}${tag(plans[i]) ? `<small>${e(tag(plans[i]))}</small>` : ''}</button>`).join('')}</div>`;
}

export function legChips(legs) {
  return legs
    // (A walk under 2 minutes anywhere, or under 3 between rides, is just getting on and off.)
    .filter((l, i) => !(l.mode === 'walk' && legs.length > 1 && (l.dur < 120 || (l.dur < 180 && i > 0 && i < legs.length - 1))))
    .map((l, _, all) => {
      const c = legColor(l);
      // A walk or a ride of your own: its minutes; a bus or train: its line. A YouBike ride the bike
      // glyph on its amber (YouBike's word logo, shrunk to a chip, couldn't be read: Jay 12-24).
      const mins = `${Math.max(1, Math.round((l.dur || 0) / 60))}′`;
      if (l.mode === 'walk') return `<span class="ot-leg walk" aria-label="${W('步行', 'Walk')} ${mins}">${icon('walk')}${mins}</span>`;
      if (l.mode === 'bike') return `<span class="ot-leg bike" style="--c:${e(deepOf(c))};--ink:${inkOnDeep(c)}" aria-label="${l.ebike ? W('電輔車', 'E-bike') : 'YouBike'} ${mins}">${icon('bike')}${l.ebike ? icon('bolt') : ''}<b>${mins}</b></span>`;
      // A train: its kind and number apart (a narrow row keeps the number, the colour says the kind).
      const label = l.mode === 'hsr' && l.train?.no ? `${MODE_NAME.hsr} ${l.train.no}` : legLabel(l);
      const [, kind, no] = (l.mode === 'tra' || l.mode === 'hsr') && /^(.*\S)\s+(\d{1,4}[A-Z]?)$/.exec(label) || [];
      return `<span class="ot-leg" style="--c:${e(deepOf(c))};--ink:${inkOnDeep(c)}">${icon(l.mode)}<b>${no ? `<span class="k">${e(kind)} </span>${e(no)}` : e(label)}</b></span>`;
    })
    .join('<span class="ot-leg-sep">›</span>');
}

// One line, never two (feedback: a trip on two rows is hard to read):
// each row is drawn tighter, a step at a time, until it fits its width
// (.f1 tighter chips, .f2 a train's number only, .f3 no walks, .f4 smaller,
// .f5 a ride's colour and number without its icon, .f6 a train journey's
// change stations: the last thing to go, so they stay at 320; a row that loses
// them anyway is drawn again from f1 without them, so it keeps what then fits);
// `group`: rows that take the same step (a card's time lines alike).
const FIT_STEPS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
const overflows = el => el.scrollWidth > el.clientWidth + 1;
export function fitRows(rows, { group = false } = {}) {
  rows = [...rows].filter(r => r.isConnected && r.clientWidth);
  for (const r of rows) r.classList.remove(...FIT_STEPS);
  let need = 0;
  for (const r of rows) {
    let k = 0;
    while (k < FIT_STEPS.length && overflows(r)) r.classList.add(FIT_STEPS[k++]);
    if (!group && k === FIT_STEPS.length) {
      r.classList.remove(...FIT_STEPS.slice(0, -1));
      for (k = 0; k < FIT_STEPS.length - 1 && overflows(r); ) r.classList.add(FIT_STEPS[k++]);
    }
    need = Math.max(need, k);
  }
  if (group) for (const r of rows) r.classList.add(...FIT_STEPS.slice(0, need));
}
// Every row in `box` fitted, now and when its width changes (a phone turned, a font loaded).
const fitted = new WeakSet();
export function fitLegs(box) {
  if (!box) return;
  const run = () => {
    fitRows(box.querySelectorAll('.ot-legs, .ot-jny-legs'));
    for (const card of box.querySelectorAll('.ot-fit-group')) fitRows(card.querySelectorAll('.ot-fit-row'), { group: true });
    // A plan's top line: its times whole before any tag (「最少轉乘」 dropped, never "09:…").
    for (const top of box.querySelectorAll('.ot-plan-top')) {
      const time = top.querySelector('.ot-plan-time');
      const tags = [...top.querySelectorAll('.ot-tag')];
      for (const x of tags) x.style.display = '';
      while (time && time.scrollWidth > time.clientWidth + 1 && tags.length) tags.pop().style.display = 'none';
    }
  };
  run();
  document.fonts?.ready?.then(run);
  if (!fitted.has(box) && typeof ResizeObserver !== 'undefined') {
    fitted.add(box);
    let w = box.clientWidth;
    new ResizeObserver(() => box.clientWidth !== w && ((w = box.clientWidth), run())).observe(box);
  }
}

export const timeRange = (dep, arr) => `${hm(dep)} – ${hm(arr)}`;

// A line of "updated N seconds ago".
export function ago(at, now = Date.now()) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 15 ? W('剛剛更新', 'Updated just now') : s < 60 ? W(`${s} 秒前更新`, `Updated ${s}s ago`) : W(`${Math.round(s / 60)} 分鐘前更新`, `Updated ${Math.round(s / 60)} min ago`);
}
