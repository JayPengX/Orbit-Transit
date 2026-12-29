// The shelves of 地圖's sheet (Maps' home): few calm shelves, big pictures,
// what the app already knows put first.
//
//   常用  solid tiles each in its place's colour: 家, 公司, 學校 and your pins, and one to
//         add; a tap plans a trip there (feedback: "too like Apple Maps", its round tiles gone)
//   建議  the best one to three things to do now (suggest.mjs ranks them): the
//         first a solid block in its colour, the rest rows; each opens what it already opens
//   最近  where you looked lately, each one forgettable
//   附近  the next buses at the stops around you, the YouBike stations
//
// Nothing here asks a new question of any server: the pinned buses' times, the
// stops and YouBike around you, the day's trains are what 交通 reads too. The
// sheet's other contents (search results, a card) are tab-map's.

import * as kitUI from '#kit/ui.mjs';
import { suggest } from './suggest.mjs';
import { cardsShown, placeChance } from './learn.mjs';
import { tripNow, keptLead, pinnedTrainsNext, rideNow } from './tab-go.mjs';
import { stopsEta, etaFor } from './bus.mjs';
import { nearBusRows, nearBikes, inTime } from './near-ui.mjs';
import { nearStops, keptNear, keepNear, nearMoved, fitStrips } from './bus-ui.mjs';
import { wayStyle, stationLabel, icon, legChips, fitLegs } from './ui.mjs';
import { COLOR, PLACE_COLOR, tile, tripTile, tripIconKey, bikeTile, bikeStats, countHtml, tick, tag } from './look.mjs';
import { tripKey } from './store.mjs';
import { e, hm, distText, meters, shown } from './util.mjs';

// Where you already are (within 100 m): 這裡, not 0 公尺.
const near = m => (m < 100 ? W('這裡', 'Here') : distText(m));
import { W } from '#kit/lang.mjs';

const PLACE_WORD = { home: W('家', 'Home'), work: W('公司', 'Work'), school: W('學校', 'School') };
const RECENTS = 4;
const NEAR_BUSES = 4;
// A read of the pinned buses and the stops around you is this old before it is asked again.
const FRESH_MS = 20_000;

// 常用's tiles: the places in the order set in 地點's 編輯 (feedback: it put 家, 公司, 學校 first
// whatever that order was, so dragging there seemed to do nothing).
const placeColor = kind => PLACE_COLOR[kind] || COLOR.place;
export const favTiles = (places, here) =>
  places.map(p => `<button class="ot-fav" type="button" data-fav="${e(p.id)}" style="--t:${placeColor(p.icon)}">${placeTile(p.icon)}<b>${e(shown(p.name))}</b>${here ? `<small>${e(near(meters(here.lat, here.lon, p.lat, p.lon)))}</small>` : ''}</button>`).join('');

// A shelf's head (the kit's).
const head = (title, { more = '', moreTap = '', ai = false } = {}) => kitUI.sectionHeadHtml(title, { more, moreTap, ai });
// A saved place's tile, in its own colour (the kit's).
const placeTile = kind => kitUI.placeTileHtml(kind);

export function createHome(box, ctx, act) {
  // (The stops around you kept from the last read, shown at once; `near`: where they were read.)
  const kept = keptNear(ctx.here);
  const S = { stops: kept?.stops ?? null, near: kept, bikes: null, pinned: new Map(), pinnedAt: 0, trains: [], read: 0, sug: [] };
  let last = '';
  let ticker = 0;
  let running = false;

  // ---- what each shelf says ----

  const favs = () => {
    const here = ctx.here;
    const tiles = [favTiles(ctx.data.places, here)];
    // 家 not set yet: its tile waits, to be filled in with a tap. (Never an empty 公司: not everyone
    // has one (feedback); 公司 or 學校 is added with ＋ by whoever goes there.)
    const ghosts = ['home'].filter(k => !ctx.data.places.some(p => p.icon === k)).map(k => `<button class="ot-fav ghost" type="button" data-fav-add="${k}" style="--t:${placeColor(k)}">${placeTile(k)}<b>${e(PLACE_WORD[k])}</b><small>${W('加入', 'Add')}</small></button>`);
    const add = `<button class="ot-fav add" type="button" data-fav-add="" aria-label="${W('釘選地點', 'Pin a place')}"><span class="ot-fav-plus">${icon('plus')}</span><b>${W('新增', 'New')}</b></button>`;
    return `<section class="ot-shelf">${head(W('常用', 'Favorites'))}<div class="q-rail ot-favs">${[...tiles, ...ghosts, add].join('')}</div></section>`;
  };

  // What the sheet has to say now, ranked (suggest.mjs).
  const candidates = () => {
    const now = Date.now();
    const here = ctx.here;
    const trips = ctx.data.saved
      .map(t => ({ t, w: tripNow(t, here, now) }))
      // (A time just gone is still news for a few minutes: `late`.)
      .filter(x => x.w && (x.w.at || x.w.late))
      .map(({ t, w }) => {
        const plan = w.at ? keptLead(w, { prefs: ctx.data.prefs, here, picks: t.picks, now }) : null;
        // (By an arrival time with no way found yet, the time is when it must be there by, not when to leave.)
        const arriveBy = w.by === 'arrive' && !plan && w.at ? w.at : null;
        return { id: w.id, label: w.label, from: w.from, to: w.to, dated: !!t.date, leaveAt: plan ? plan.dep : w.at || w.late, plan, arriveBy, w, recurring: w.recurring, today: w.today };
      });
    const buses = ctx.data.groups
      .flatMap(g => g.items)
      .map(it => {
        const r = { ...it, ...rideNow(it, here) };
        const v = etaFor(S.pinned, r);
        const live = v?.status === 0 && v.sec != null;
        return { id: it.id, route: it.route, stop: r.stop, toward: r.off ? r.off.stop : r.headsign, at: live ? (v.t ?? S.pinnedAt) + v.sec * 1000 : null, live, last: Boolean(v?.last), d: here && r.lat != null ? meters(here.lat, here.lon, r.lat, r.lon) : null, it, r };
      });
    const trains = S.trains
      .map(({ p, rows }) => {
        const x = rows.find(r => r.dep != null && r.dep > now - 60_000);
        return x ? { id: p.id, p, from: stationLabel(p.from), to: stationLabel(p.to), dep: x.dep, arr: x.arr, label: x.label, delay: x.delay, hsr: p.from.sys === 'hsr' } : null;
      })
      .filter(Boolean);
    const bikes = (S.bikes || []).map(b => ({ ...b, d: b.walk?.dist ?? b.d }));
    return suggest({ now, here, places: ctx.data.places, trips, buses, trains, bikes, recents: ctx.data.trips, fb: placeChance(now) });
  };

  // One suggestion as { glyph, eyebrow, title, sub, tags, at, big, color, body }.
  const say = x => {
    if (x.kind === 'trip') {
      const p = x.plan;
      return {
        glyph: 'route',
        eyebrow: x.label,
        title: `${x.from ? x.from.name : W('目前位置', 'Here')} → ${x.to.name}`,
        at: x.leaveAt,
        facts: [x.arriveBy ? W(`${hm(x.arriveBy)} 前到`, `Arrive by ${hm(x.arriveBy)}`) : W(`${hm(x.leaveAt)} 出發`, `Leave ${hm(x.leaveAt)}`), p ? W(`${hm(p.arr)} 到`, `Arrive ${hm(p.arr)}`) : ''],
        body: p ? `<span class="ot-legs ot-hc-legs">${legChips(p.legs)}</span>` : '',
        tile: tripTile(x.w?.rev ? '' : x.label, ctx.data.places.find(q => x.to && meters(q.lat, q.lon, x.to.lat, x.to.lon) < 80), x.dated),
        color: PLACE_COLOR[tripIconKey(x.w?.rev ? '' : x.label, ctx.data.places.find(q => x.to && meters(q.lat, q.lon, x.to.lat, x.to.lon) < 80), x.dated)] || COLOR.route
      };
    }
    if (x.kind === 'bus')
      return {
        glyph: 'bus',
        eyebrow: W('釘選公車', 'Pinned bus'),
        title: `${x.route} ${W('往', 'to')} ${shown(x.toward || '') || '—'}`,
        sub: W(`${x.stop} 上車`, `Board at ${shown(x.stop)}`),
        at: x.at,
        floor: true,
        live: true,
        facts: [x.d != null ? distText(x.d) : ''],
        warn: x.last ? W('末班車', 'Last bus') : '',
        tile: tile('bus', COLOR.bus),
        color: COLOR.bus
      };
    if (x.kind === 'train')
      return {
        glyph: x.hsr ? 'hsr' : 'tra',
        eyebrow: x.hsr ? W('高鐵', 'HSR') : W('台鐵', 'TRA'),
        title: `${x.from} → ${x.to}`,
        at: x.dep,
        facts: [`${hm(x.dep)}${x.arr ? ` → ${hm(x.arr)}` : ''}`, x.label],
        warn: x.delay ? W(`晚 ${x.delay} 分`, `${x.delay} min late`) : '',
        tile: tile(x.hsr ? 'hsr' : 'tra', x.hsr ? COLOR.hsr : COLOR.tra),
        color: x.hsr ? COLOR.hsr : COLOR.tra
      };
    if (x.kind === 'bike') {
      const n = (x.bikes || 0) + (x.ebike || 0);
      return {
        glyph: 'bike',
        eyebrow: W('附近的 YouBike', 'YouBike near you'),
        title: x.name,
        big: bikeStats(x),
        num: n,
        facts: [x.d != null ? distText(x.d) : ''],
        tile: bikeTile(),
        color: COLOR.bike
      };
    }
    if (x.kind === 'usual') {
      const d = ctx.here ? meters(ctx.here.lat, ctx.here.lon, x.place.lat, x.place.lon) : null;
      return {
        glyph: 'route',
        eyebrow: W('常在這時候去', 'You often go now'),
        title: x.place.name || W('地圖上的位置', 'Spot on the map'),
        ...(d != null ? { big: `<strong class="q-focus-value ot-count">${e(distText(d))}</strong>`, numText: distText(d) } : {}),
        facts: [d != null ? W('從目前位置', 'From here') : ''],
        tile: tile('route', COLOR.route),
        color: COLOR.route
      };
    }
    // 回家, or a working day's 去公司 / 去學校 from the places pinned.
    const go = x.kind === 'go';
    return {
      glyph: go ? x.place.icon : 'home',
      eyebrow: go ? (x.place.icon === 'school' ? W('去學校', 'To school') : W('去公司', 'To work')) : W('回家', 'Head home'),
      title: x.place.name,
      big: `<strong class="q-focus-value ot-count">${e(distText(x.d))}</strong>`,
      numText: distText(x.d),
      facts: [W('從目前位置', 'From here')],
      tile: placeTile(go ? x.place.icon : 'home'),
      color: placeColor(go ? x.place.icon : 'home')
    };
  };

  // The first suggestion: a solid block in its own colour (a trip's place, the bus's green, a
  // train's kind), white over it. Its tile and what it is on top; the number that matters big,
  // the facts at its side; then its chips. Orbit's own, not a map app's grey card (feedback).
  const hero = (x, s, big) => {
    const facts = s.facts.filter(Boolean).map(f => `<span>${e(f)}</span>`).join('');
    const stack = x.kind === 'bike';
    return `<button class="ot-sgx q-press${stack ? ' is-stack' : ''}" type="button" data-sg="${e(x.key)}" style="${e(wayStyle(s.color || COLOR.route))}"><span class="ot-sgx-top">${s.tile}<span class="ot-sgx-what"><small>${e(s.eyebrow)}</small><b>${e(shown(s.title))}</b></span>${s.live ? `<span class="ot-sgx-live">${W('即時', 'Live')}</span>` : ''}</span>${big || facts ? `<span class="ot-sgx-main">${big}${facts || s.warn ? `<span class="ot-sgx-facts">${facts}${s.warn ? tag(s.warn, 'red') : ''}</span>` : ''}</span>` : ''}${s.sub ? `<small class="ot-sgx-sub">${e(s.sub)}</small>` : ''}${s.body || ''}</button>`;
  };

  const sugHtml = list => {
    if (!list.length) return '';
    S.sug = list;
    // (Each guess of a place on screen, once a day, for what it learns: learn.mjs.)
    cardsShown(list.filter(x => x.kind === 'home' || x.kind === 'go' || x.kind === 'usual').map(x => x.place));
    const cards = list.map((x, i) => {
      const s = say(x);
      const big = s.big || (s.at != null ? countHtml(s.at, { floor: Boolean(s.floor), cls: 'q-focus-value' }) : '');
      if (i === 0) return hero(x, s, big);
      // The rest: a row, its number on the right.
      const end = s.num != null ? `<span class="ot-eta"><strong class="ot-eta-n">${s.num}</strong><small>${W('台', 'bikes')}</small></span>` : s.numText ? `<span class="ot-eta"><strong class="ot-eta-n sm">${e(s.numText)}</strong></span>` : s.at != null ? `<span class="ot-eta">${countHtml(s.at, { floor: Boolean(s.floor), cls: 'ot-eta-n' })}<small>${e(hm(s.at))}</small></span>` : '';
      return `<button class="q-ritem ot-sg" type="button" data-sg="${e(x.key)}">${s.tile}<span class="q-ritem-text"><span class="q-ritem-title">${e(s.eyebrow)}</span><small>${e(s.title)}</small></span>${end}</button>`;
    });
    const [first, ...rest] = cards;
    return `<section class="ot-shelf ot-sugs">${head(W('建議', 'For you'), { ai: true })}${first}${rest.length ? `<div class="q-rowcard">${rest.join('')}</div>` : ''}</section>`;
  };

  const recents = () => {
    const list = ctx.data.trips.slice(0, RECENTS);
    if (!list.length) return '';
    const here = ctx.here;
    const rows = list.map(x => {
      const k = tripKey(x);
      return `<div class="q-ritem ot-rec"><button class="ot-rec-main" type="button" data-recent="${e(k)}"><span class="ot-rec-i">${icon('clock')}</span><span class="q-ritem-text"><span class="q-ritem-title">${e(x.name || W('地圖上的位置', 'Spot on the map'))}</span>${here ? `<small>${e(distText(meters(here.lat, here.lon, x.lat, x.lon)))}</small>` : ''}</span></button><button class="q-icon-btn ot-rec-x" type="button" data-del-recent="${e(k)}" aria-label="${W('刪除這筆', 'Delete')}">${icon('x')}</button></div>`;
    });
    return `<section class="ot-shelf">${head(W('最近', 'Recents'), { more: W('清除', 'Clear'), moreTap: 'clear-recents' })}<div class="q-rowcard">${rows.join('')}</div></section>`;
  };

  const nearby = () => {
    if (!ctx.here) return '';
    const rows = nearBusRows(S.stops, { max: NEAR_BUSES });
    const bikes = nearBikes(S.bikes);
    if (!rows && !bikes) return '';
    return `<section class="ot-shelf">${head(W('附近', 'Nearby'))}${rows ? `<div class="q-rowcard">${rows}</div>` : ''}${bikes}</section>`;
  };

  // ---- drawing ----

  function draw() {
    const html = `${favs()}${sugHtml(candidates())}${recents()}${nearby()}`;
    if (html === last) return;
    last = html;
    const rails = [...box.querySelectorAll('.q-rail')].map(r => r.scrollLeft);
    box.innerHTML = html;
    box.querySelectorAll('.q-rail').forEach((r, i) => (r.scrollLeft = rails[i] || 0));
    kitUI.wireLogos(box);
    fitStrips(box);
    fitLegs(box);
  }

  // ---- reading (what 交通 reads too; the kept copies first) ----

  async function readStops() {
    const h = ctx.here;
    if (!h) return;
    const read = nearStops(h, { n: 3, r: 350 }).then(
      stops => {
        if (ctx.here !== h && S.near?.at > 0 && !nearMoved(S.near, ctx.here)) return;
        S.stops = keepNear(h, stops);
        S.near = { at: Date.now(), lat: h.lat, lon: h.lon };
      },
      () => {
        if (nearMoved(S.near, h)) S.stops = [];
      }
    );
    const done = await inTime(read);
    // (Moved away from where the stops shown were read, and the new ones slow:
    // none until they land, never the old place's stops under 附近 with their
    // old distances, 月港車站's buses 130 m away while you stood in 星河.)
    if (!done && nearMoved(S.near, h)) S.stops = [];
    // (Never bars for ever: nothing yet, nothing shown; the read lands in its own time.)
    S.stops ||= [];
    if (!done) read.then(draw);
  }
  async function readPinned() {
    const items = ctx.data.groups.flatMap(g => g.items).map(it => ({ ...it, ...rideNow(it, ctx.here) }));
    if (!items.length) return (S.pinned = new Map());
    try {
      S.pinned = await stopsEta(items);
      S.pinnedAt = Date.now();
    } catch {}
  }
  async function readTrains() {
    try {
      S.trains = await pinnedTrainsNext(ctx);
    } catch {}
  }
  // The shelves' own reads, at most each 20 s; the day's trains a moment later (they are the heaviest, and not what the first look is for).
  let trainsLater = 0;
  let trainsAt = 0;
  let inflight = null;
  async function refresh({ force = false } = {}) {
    // (Nothing around you to read before the phone says where you are: asked again when it does.)
    if (!ctx.here) return draw();
    if (inflight && !force) return inflight;
    // (Somewhere else than the stops were read for: the phone's fix after the last place kept. Read now.)
    if (nearMoved(S.near, ctx.here)) force = true;
    if (!force && Date.now() - S.read < FRESH_MS) return draw();
    S.read = Date.now();
    inflight = Promise.allSettled([readStops(), readPinned()]).finally(() => (inflight = null));
    await inflight;
    draw();
    if (ctx.data.pins.length && !trainsLater && Date.now() - trainsAt > 60_000) {
      trainsLater = setTimeout(async () => {
        trainsAt = Date.now();
        await readTrains();
        trainsLater = 0;
        draw();
      }, 1500);
    }
  }

  // ---- taps ----

  box.addEventListener('click', ev => {
    const t = ev.target;
    const fav = t.closest('[data-fav]');
    if (fav) return act.place(ctx.data.places.find(p => p.id === fav.dataset.fav));
    const add = t.closest('[data-fav-add]');
    if (add) return act.add(add.dataset.favAdd);
    const sg = t.closest('[data-sg]');
    if (sg) {
      const x = S.sug.find(y => y.key === sg.dataset.sg);
      if (!x) return;
      // (A bike's own fields kept: the card opens the station itself.)
      if (x.kind === 'bike') return act.bike(S.bikes?.find(b => b.uid === x.uid));
      if (x.kind === 'usual') return act.recent(x.place);
      const toPlace = x.kind === 'home' || x.kind === 'go';
      return act[toPlace ? 'place' : x.kind]?.(toPlace ? x.place : x);
    }
    const del = t.closest('[data-del-recent]');
    if (del) return act.delRecent(del.dataset.delRecent);
    if (t.closest('[data-more="clear-recents"]')) return act.clearRecents();
    const rec = t.closest('[data-recent]');
    if (rec) return act.recent(ctx.data.trips.find(x => tripKey(x) === rec.dataset.recent));
    const bk = t.closest('[data-bk]');
    if (bk) return act.bike(S.bikes?.find(b => b.uid === bk.dataset.bk));
    const rt = t.closest('[data-route]');
    if (rt) return act.route(JSON.parse(rt.dataset.route));
  });

  return {
    el: box,
    draw,
    refresh,
    // YouBike stations around you, as the map reads them (tab-map's nearBikes): [{ ...station, walk, d }].
    setBikes(rows) {
      S.bikes = rows;
      draw();
    },
    start() {
      if (running) return;
      running = true;
      ticker = setInterval(() => tick(box), 5000);
    },
    stop() {
      running = false;
      clearInterval(ticker);
      clearTimeout(trainsLater);
      trainsLater = 0;
    }
  };
}
