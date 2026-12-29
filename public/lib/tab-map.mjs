// 地圖: the home tab. The map (Google's, or Taiwan's NLSC map past the
// month's cap) with what's around: YouBike stations with their bikes now
// (regular and 電輔車), every bus stop, 台鐵, 高鐵 and metro stations. Search
// for a place, tap anything for its card (a bike station's bikes and docks,
// a stop's buses, a station's next trains), and plan a trip there: from
// where you are (or any place: a pinned one, a search, a spot on the map),
// the recommendations first, then the rest; each one opens its steps and
// starts navigation.

import { createMap } from './map.mjs';
import { watchHeading, askCompass, gpsFix, unwrap } from './compass.mjs';
import { fitNumbers, netState, rec } from '#kit/orbit.mjs';
import * as suite from '#kit/suite.mjs';
import { recentFixes, searchPlaces, placeDetails, errorText, watchPosition, roadPath, walkTo, walksTo, walkKnown as walkKnownAt, whereIs, liveMs, bikeMs, onFresh, whileSeen } from './api.mjs';
import { cityBikes, bikeLevel } from './bike.mjs';
import { stationsNear, cityRoutes, BEARING, stopSides, stopGroups } from './bus.mjs';
import { railStations, metroSystems, traBoard, hsrBoard, railNetwork } from './raildata.mjs';
import { rideBookHtml, openBooking } from './book.mjs';
import { OPERATORS, stationTitle } from './metro.mjs';
import { stationGroup, loadBoards, boardHtml, codesHtml } from './metro-ui.mjs';
import { planTrip, findAboard, planAboard, planTicket, spotOf } from './planner.mjs';
import { trainsNumbered, boardAlight, rideOf, ticketOf } from './ticket.mjs';
import { aboardName, motion, busPace, trainPace } from './aboard.mjs';
import { liveTimes, officialLeg } from './live.mjs';
import { stationEta, bikesAround, etaAround } from './near.mjs';
import { nearBikes as nearBikeCards } from './near-ui.mjs';
import { underWay } from './underway.mjs';
import { keepBranches, branchWay } from './branch.mjs';
import { resumeOf, navEta, navSnap, navHere, laterEnd, ownWayNow, busView, redrawNav, startNav, pickedPlan, navigating, canNav, NAV_LEAD, savedNav, keepNav, stopNav, forgetNav, mapsLink, mapsName, GOOGLE_ID, busPath, trainStops, navNow, setNavMin, navStopAt, navChangeOff, wayText, stageView, navRetarget, navRest, navStops, navPickTimes, navCatchUp, navCanPick, navBranches, navBranch, navBest, navLater, lateShown, nextStretch, navDot } from './nav.mjs';
import { hop, laterOf, walkPlan, parkedAt, findEdit, findOff } from './nav-edit.mjs';
import { fastest } from './trouble.mjs';
import { setNavPush, setBikePush, notifyLocal } from './alerts.mjs';
import { rental, onRental, startRental, endRental, markWarned, rentalPush, swapDocks, FREE_MS, WARN_MS } from './rental.mjs';
import { railWay, railWayByStops, busWay } from './shapes.mjs';
import { bikeSwap } from './tpass.mjs';
import { pickSig, bikeTrip, finish, chainOn, keepBike, keepWins, ownPick } from './plan.mjs';
import { steadyLead } from './chase.mjs';
import { steadyPlans, samePlanAt, settled, lastRound, SETTLE_MS } from './steady.mjs';
import { addAlert, removeAlert, alertFor, onAlerts } from './alerts.mjs';
import { cleanPlace, withPlace, cleanSaved, rememberTrip, tripKey, PLACE_ICONS, iconName, LAYERS, MAX_PLACES, MAX_SAVED } from './store.mjs';
import { wentTo } from './learn.mjs';
import { sheet, sheetHead, icon, legChips, fitLegs, depChips, legColor, wayStyle, inkOn, MODE_NAME, ago, tagText, trainKind } from './ui.mjs';
import { COLOR, tile, pickRow, hero, bikeTile, bikeStats, emptyNote } from './look.mjs';
import { e, hm, minsText, distText, meters, decodeLine, uid, tw, twAt, addDays, walkSec, walkGuess, inTaiwan, stationKey, isRide, readJson, writeJson, shown, joinedPath } from './util.mjs';
import { openRoute, strip, fitStrips, busWhen, plannedAt } from './bus-ui.mjs';
import { persistentSheet } from './sheet.mjs';
import { createHome } from './home.mjs';
const plannedKey = r => `${r.routeUID}|${r.dir}|${r.stopUID}`;
import * as kit from '#kit/orbit.mjs';

import { W, en } from '#kit/lang.mjs';
import * as kitUI from '#kit/ui.mjs';
const $ = id => document.getElementById(id);
const FALLBACK = { lat: 25.0478, lon: 121.517 }; // 台北車站
const HERE = W('目前位置', 'Here');
const MAP_SPOT = W('地圖上的位置', 'Spot on the map');
const VIEW_KEY = 'orbit-transit.view';
let ctx = null;
let map = null;
// The one sheet over the map (sheet.mjs) and the shelves in it (home.mjs).
let msheet = null;
let home = null;
let card = null; // what the card shows: { kind, ... }
let stopWatch = () => {};
let following = false;
// Following you shows on 我的位置 itself (filled, as iOS Maps'), so a tap with the map already on you still answers.
const follows = on => {
  following = Boolean(on);
  $('fab-locate')?.setAttribute('aria-pressed', String(following));
};
// The map placed: where it was left, at you, or where you went (arrive): the device's first fix doesn't move it then.
let centered = false;
let reopened = () => {};
let leftAt = Infinity;
const REOPEN_MS = 5 * 60_000;
globalThis.document?.addEventListener('visibilitychange', () => {
  // (Back to the app: the step you're at framed as a tap on it would.)
  if (document.visibilityState === 'visible') return setTimeout(() => refitNav(), 350);
  if (document.visibilityState !== 'hidden') return;
  leftAt = Date.now();
  pause();
});

// What other tabs use before the map was ever opened: saving and editing trips.
export function register(c) {
  ctx = c;
  // Other tabs open a trip here (交通's plans and saved trips). Set before
  // the map is made (the app opened on 交通): the trip waits for it.
  ctx.openTrip = (from, to, opts = {}) => {
    // (查時刻's 用這班規劃: the trip around that train.)
    if (opts.ticket) when = { by: 'train', at: opts.ticket.rides[0].dep, ticket: opts.ticket };
    else if (opts.at || opts.by) when = { by: opts.by === 'arrive' ? 'arrive' : opts.at ? 'depart' : 'now', at: opts.at || null };
    else when = { by: 'now', at: null };
    if (!map) pendingTrip = { from, to, opts };
    ctx.goTab('map');
    if (map) return plan(from, to, opts);
  };
  // 交通's one tap: that plan, navigated at once when it leaves within
  // NAV_LEAD; a later one only opens (its 開始導航 is there to tap).
  // (`among`: the ways it was picked from, when it isn't the one shown first: a later train chosen is kept.)
  ctx.navPlan = (p, from, to, { among = null } = {}) => {
    if (among) p = pickedPlan(p, among);
    if (!map) pendingTrip = { nav: p, from, to };
    ctx.goTab('map');
    if (map) showPlan(p, from, to);
  };
  ctx.saveTrip = (card, opts) => saveTripSheet(card, opts);
  ctx.newTrip = async () => {
    const from = await pickPoint(W('從哪裡出發', 'From where?'), { here: true, onMap: false });
    if (!from) return;
    const to = await pickPoint(W('要去哪裡', 'Where to?'), { onMap: false });
    if (!to || to.here) return;
    saveTripSheet({ fromHere: Boolean(from.here), from, to });
  };
  // 交通's 要去哪裡 (the board, board.mjs): a place picked, its ways from here on the map.
  ctx.planTo = async () => {
    const to = await pickPoint(W('要去哪裡', 'Where to?'), { onMap: false });
    if (to && !to.here) ctx.openTrip(null, to);
  };
}

// The map's place when it didn't load: plain words (never the error's) and, online, 重試.
export const mapFailedHtml = online =>
  online
    ? kitUI.emptyHtml({ icon: 'map', title: W('地圖沒有載入', 'The map didn’t load'), action: { label: W('重試', 'Retry'), data: { 'map-retry': '1' } } })
    : `<p class="ot-empty">${W('沒有網路連線，地圖連上網路後載入', 'Offline. The map loads once you’re back.')}</p>`;

export async function init(c) {
  ctx = c;
  $('fab-locate').innerHTML = icon('locate');
  $('fab-layers').innerHTML = icon('layers');
  buildSheet();
  const view = readJson(VIEW_KEY);
  // (Never opened here before, nowhere known: where you are, briefly, not 台北車站's tiles first.)
  if (!ctx.here && !view) await Promise.race([ctx.locate(), wait(1500)]);
  const center = ctx.here || view || FALLBACK;
  const cfg = ctx.cfg?.map || { provider: 'nlsc' };
  try {
    map = await createMap($('map'), { provider: cfg.provider, key: cfg.key, center, zoom: view?.z || 16, onPick: pick, onTap: tap, onIdle: idle, onPlace: googlePlace, onDrag: dragged });
  } catch (err) {
    // (No connection the first time, before the phone kept the map: said plainly, not a script's address.
    // Online, the script's error is the log's, never the screen's: it was the map's
    // address, Google's key in it, or "maps timeout"; one tap opens it again.)
    rec('error', { where: 'transit map', message: String(err?.message || err).replace(/key=[^&\s]+/g, 'key=…').slice(0, 160) });
    const online = netState() === 'online';
    $('map').innerHTML = mapFailedHtml(online);
    $('map').querySelector('[data-map-retry]')?.addEventListener('click', () => location.reload());
    return isReady();
  }
  // Each opening, the map goes to where you are now once the phone says
  // (its first fresh fix, before the map was ready or after), as a phone's
  // own maps do: it opens where it was left or at the last fix kept, and
  // moves when the new one comes (it had stayed where it was left, so after
  // moving it opened somewhere else). Not when you've gone somewhere already
  // (a search picked, a finger on the map before the fix) or a ride is
  // being followed again (it keeps the trip in view).
  centered = centered || Boolean(savedNav());
  const arrived = here => {
    drawMe(here);
    nearBikes();
    if (!centered) {
      // (And keeps you in the middle as you move, as 我的位置 does, until a finger moves the map.)
      centered = true;
      map.setView(here.lat, here.lon, 16, aboveDy(), aboveDx());
      follow();
      // (Navigating, the stage of the trip is what's in view (navView): never you alone, re-centred over it.)
    } else if (following && !navFull()) map.setView(here.lat, here.lon, undefined, aboveDy(), aboveDx());
  };
  ctx.moved.push(arrived);
  reopened = () => {
    centered = false;
    ctx.locate().then(h => h && !centered && arrived(h));
  };
  if (ctx.here) arrived(ctx.here);
  else ctx.locate();
  wireSearch();
  drawChips();
  $('map-chips').addEventListener('click', ev => ev.target.closest('[data-chip="rental"]') && rentalSheet());
  $('fab-locate').addEventListener('click', locateMe);
  $('fab-layers').addEventListener('click', layersSheet);
  $('card').addEventListener('click', cardClick);
  ctx.togglePick = togglePick;
  ctx.addPlace = addPlace;
  (ctx.onRefresh ||= []).push(() => {
    drawChips();
    if (card) renderCard();
  });
  onAlerts(() => card?.kind === 'bus' && renderCard());
  // (Opened on the counts kept on the phone: the new ones, once in, drawn over them.)
  onFresh(path => path.includes('Bike/Availability') && bikesAgain());
  // A YouBike rental timed: its chip ticking, its notice sent, the station's card saying what you can do there.
  onRental(() => {
    rentalTick();
    if (card?.kind === 'bike') renderCard();
  });
  rentalTick();
  idle();
  // A ride being followed when the app was swiped away: on with it.
  // (From here on, a ride the Pass brings is taken up in place: navFromPass.)
  navReady = true;
  const was = savedNav();
  // (Opened from Orbit's 進行中 tab: the ride in full, not its bar. feedback.)
  if (was && suite.takeFull?.('transit')) was.min = false;
  if (was) pendingTrip = { nav: was.plan, from: was.plan.legs[0].from, to: was.plan.legs.at(-1).to, resume: resumeOf(was) };
  // Orbit's 進行中 tab tapped while this app is held there: the ride in full.
  globalThis.addEventListener?.('orbit-full', () => {
    if (!suite.takeFull?.('transit')) return;
    if (navigating()) shrinkNav(false);
    else if (pendingTrip?.resume) ((pendingTrip.resume.min = false), ctx.goTab('map'));
  });
  // (Started behind another tab, for a shrunk ride: only the ride, not the map's own refreshing.)
  if (pendingTrip) document.body.classList.contains('tab-map') ? show() : takePending();
  settle().finally(isReady);
}
let pendingTrip = null;

// The map's first screen finished, for the loading screen to lift onto
// (app.mjs, a few seconds at most): where you are now, the map's tiles,
// what's in view, and the strip of nearest stations in its order. Nothing
// pops in after it.
let isReady = () => {};
export const ready = new Promise(r => (isReady = r));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function settle() {
  const step = f => globalThis.__bootStep?.('', f);
  step(0.85);
  // What's in view asked now, beside the tiles (Google's map has no bounds
  // before its first frame: asked again after them, from the phone's copies).
  drawLayers();
  // A fresh fix, briefly (the one kept on the phone stands in after that).
  if (!ctx.here || Date.now() - (ctx.here.at || 0) > 60_000) await Promise.race([ctx.locate(), wait(1500)]);
  // (The tiles at most 1.5 s: on a poor connection the rest isn't held up by them.)
  await Promise.race([map.tiles(), wait(1500)]);
  step(0.92);
  // (As they stand after any move that fix made: the last drawing of each.)
  drawLayers();
  await Promise.race([Promise.all([drawn, nearDone]), wait(2500)]);
  await Promise.race([Promise.all([drawn, nearDone]), wait(500)]);
  step(1);
}
function showPlan(p, from, to, resume = null) {
  // (A ride being navigated goes on, shrunk to its bar, while this one opens: never both cards at once.)
  if (!resume && navFull()) shrinkNav(true);
  card = { kind: 'plans', from: { name: from?.name || HERE, lat: from?.lat, lon: from?.lon }, fromHere: !from || from.name === HERE, to, lat: to.lat, lon: to.lon, plans: [{ ...p, top: true, lead: true, weak: false, times: [] }], sel: 0, more: false, sources: {} };
  document.body.classList.add('ot-planning');
  // Navigated at once only when it's time to set out (or resumed); a plan
  // for later opens, to look at. A ride already being navigated (shrunk, you
  // went to 交通 to look at something else) isn't replaced by a tap: the plan
  // opens, and its 開始導航 is there.
  // (A ride resumed goes on even past its planned arrival: a late bus is still being ridden.)
  if (resume || (canNav(p) && !navigating() && p.dep - Date.now() <= NAV_LEAD)) {
    renderCard();
    drawPlan(p, { fit: false });
    return navigate(card.plans[0], resume);
  }
  card.sel = 0;
  if (msheet && msheet.detent !== half()) msheet.set(half());
  renderCard();
  drawPlan(p, { fit: true });
}

// The ride as another place left it (one account, many places: underway.mjs),
// taken up here: kept on the phone first (an opening on its way picks it up
// from there), then, once the map has begun, the one here put down quietly
// and this one gone on with, where it was; ended there, ended here.
let navReady = false;
function navFromPass(x) {
  if (!navReady) return keepNav(x);
  const was = navigating();
  if (was) putDown();
  keepNav(x);
  // (Over, or past keeping: nothing to go on with.)
  const go = savedNav();
  if (!go) {
    if (pendingTrip?.nav) pendingTrip = null;
    if (was) ctx.status(W('這趟已在別處結束', 'This trip was ended elsewhere'));
    return;
  }
  pendingTrip = { nav: go.plan, from: go.plan.legs[0].from, to: go.plan.legs.at(-1).to, resume: resumeOf(go) };
  // (Shrunk to its bar it goes on behind the tab you're on; else on the map, as at an opening.)
  if (!go.min) return ctx.goTab('map');
  if (map) takePending();
}
underWay('nav', { now: () => savedNav(), take: navFromPass, until: x => (x.plan?.arr ? x.plan.arr + 45 * 60_000 : undefined) });
// The ride here put down without ending it (another place has it now).
function putDown() {
  try {
    stopNav();
  } catch {}
  follows(false);
  document.body.classList.remove('ot-navigating', 'ot-nav-min', 'ot-planning');
  $('nav').hidden = true;
  $('nav-mini').innerHTML = '';
  try {
    closeCard();
  } catch {
    card = null;
    $('card').hidden = true;
  }
  map?.resize();
  msheet?.relayout();
}

// A trip another tab sent before the map was made (or a ride to go on with).
function takePending() {
  const t = pendingTrip;
  pendingTrip = null;
  if (!t.nav) return plan(t.from, t.to, t.opts);
  // A ride kept on the phone that can't be taken up again (a plan kept by an
  // older app, a step this one reads otherwise) ends, said once: never a map
  // stuck on a sheet with nothing in it at every opening (feedback).
  const failed = err => {
    rec('error', { where: 'transit resume', message: String(err?.message || err).slice(0, 160) });
    try {
      stopNav();
    } catch {}
    forgetNav();
    document.body.classList.remove('ot-navigating', 'ot-nav-min', 'ot-planning');
    $('nav').hidden = true;
    try {
      closeCard();
    } catch {
      card = null;
      $('card').hidden = true;
    }
    msheet?.relayout();
    ctx.status(W('上一趟導航接不下去，已經結束', 'Couldn’t pick up the last trip; it has ended'));
  };
  try {
    return Promise.resolve(showPlan(t.nav, t.from, t.to, t.resume)).catch(failed);
  } catch (err) {
    failed(err);
  }
}
export function show({ back = false } = {}) {
  map?.resize();
  msheet?.relayout();
  home?.start();
  // Back after a while with nothing open: an opening again, the map on where you are now.
  if (back && map && Date.now() - leftAt > REOPEN_MS && !card && !navFull() && !pendingTrip && !ctx.mapFocus) reopened();
  // (Following you, back from away: the watch started again, as iOS's can stay silent.)
  else if (back && map && following && !navigating()) follow();
  if (pendingTrip && map) return takePending();
  // Back to the app while navigating: the stage you're at again, once the page has its size.
  if (map && navFull()) restoreNav();
  // A station sent from another tab (捷運's 在地圖上看).
  if (map && ctx.mapFocus) {
    const st = ctx.mapFocus;
    ctx.mapFocus = null;
    return arrive({ kind: st.sys, item: st, lat: st.lat, lon: st.lon });
  }
  if (card) refreshCard();
  bikesBeat();
}
// YouBike's counts read again while the map is seen (every 30 s, 開發's
// transitBike): the strip, the stations on the map and an open station's
// card, each number swapped in place (feedback: they stayed
// as they were when the map was drawn).
function bikesBeat() {
  nearBikes();
  clearInterval(bikeTimer);
  bikeTimer = setInterval(bikesAgain, bikeMs());
}
function bikesAgain() {
  if (document.visibilityState === 'hidden') return;
  nearBikes();
  if (map && ctx.data.layers.bike && map.zoom() >= 15 && !navFull()) drawLayers();
  if (card?.kind === 'bike') refreshCard();
}
export function hide() {
  // (An open search list doesn't follow you to another tab, or into navigation.)
  closeResults({ keep: true });
  home?.stop();
  stopWatch();
  follows(false);
  pause();
}
// Nothing on the map read again while it isn't seen (another tab, the app
// away): show() reads the card and the strip again and starts them over.
function pause() {
  clearInterval(bikeTimer);
  clearInterval(cardTimer);
}

// ---- The YouBike stations nearest you, along the bottom of the map --------------------------------

let bikeTimer = 0;
let nearRun = 0;
// (Settled once the strip is drawn, or a newer one is: the loading screen waits on it.)
let nearDone = Promise.resolve();
function nearBikes() {
  // (The sheet's shelves are read with them: the loading screen lifts onto both. Not while a card or the
  // search's results cover them (TDX's stops near you, an advanced ask, every 30 s under a stop card):
  // read again as they show, sync below.)
  nearDone = Promise.all([nearBikesNow(), shelvesShown() ? home?.refresh() : null]);
  return nearDone;
}
const shelvesShown = () => ($('msheet')?.dataset.shows || 'home') === 'home';
async function nearBikesNow() {
  const h = ctx.here;
  if (!h || !ctx.data.layers.bike) return void home?.setBikes([]);
  // (Not shown navigating or looking at a trip: not asked then; show() asks again after.)
  if (navigating() || document.body.classList.contains('ot-planning')) return;
  const run = ++nearRun;
  const city = await ctx.cityOf(h.lat, h.lon);
  const list = city ? await cityBikes(city).catch(() => []) : [];
  if (run !== nearRun) return nearDone;
  const near = list
    .map(s => ({ s, d: meters(h.lat, h.lon, s.lat, s.lon) }))
    .filter(x => x.d <= 1000)
    .sort((a, b) => a.d - b.d)
    .slice(0, 5);
  // Drawn once, in its order: each walk by the streets (walksFrom, one ask
  // for the five; kept on the phone, so a reopen has them at once); one not
  // in after 1.5 s by the straight line, until the next time.
  const asked = walksFrom(h, near.map(x => x.s));
  const ws = await Promise.race([asked, new Promise(r => setTimeout(() => r(near.map(x => walkKnown(h, x.s))), 1500))]);
  if (run !== nearRun) return nearDone;
  const rows = near.map((x, k) => ({ ...x, walk: ws[k] || walkGuess(x.d) })).sort((a, b) => a.walk.dist - b.walk.dist);
  // The shelf under 附近: the bikes there now big (the 電輔車 beside), the docks, the walk.
  home?.setBikes(rows.map(({ s, d, walk }) => ({ ...s, d, walk })));
}
// Navigating with its card on the map (not shrunk to the bar to do something else).
const navFull = () => navigating() && !navNow()?.min;

// ---- The device -------------------------------------------------------------------------------

// You: the blue dot, and the way the phone faces as a soft beam from it (compass.mjs).
let facing = null;
let stopFacing = null;
// On a bus or train no beam (feedback: "I don't need my direction when I am on a bus"):
// navigation says you're aboard, or you've been moving at a bus's or train's pace.
let riding = false;
const ridingNow = () => {
  if (navNow()?.aboard) return true;
  const m = motion(recentFixes());
  return busPace(m) || trainPace(m);
};
function drawMe(h) {
  riding = ridingNow();
  // (On board: on the ride's line, never across the fields beside it.)
  const at = navDot(h);
  map?.layer('me').set([{ id: 'me', lat: at.lat, lon: at.lon, cls: 'me', z: 50, html: '<b class="ot-beam"></b><i class="ot-me"></i>' }]);
  gpsFix(h);
  stopFacing ||= watchHeading(turnBeam);
  turnBeam(facing);
}
let shownTurn = null;
function turnBeam(deg) {
  facing = deg;
  const beam = $('map')?.querySelector('.ot-beam');
  if (!beam) return;
  beam.classList.toggle('on', deg != null && !riding);
  if (deg == null || riding) return;
  shownTurn = unwrap(shownTurn, deg);
  beam.style.transform = `rotate(${shownTurn.toFixed(1)}deg)`;
}
async function locateMe() {
  // (Where you were last seen, at once, however long ago: standing still, the watch has nothing new
  // to say and the fresh fix can take seconds, and a tap that waited on it looked like a dead button.)
  const was = ctx.here;
  if (was) {
    map.setView(was.lat, was.lon, Math.max(map.zoom(), 16), aboveDy(), aboveDx());
    follow();
  }
  const h = await ctx.locate({ force: true });
  if (!h) return ctx.status(W('無法取得位置：請在設定允許定位', 'Can’t get your location: allow it in Settings'));
  map.setView(h.lat, h.lon, Math.max(map.zoom(), 16), aboveDy(), aboveDx());
  follow();
}
function follow() {
  follows(true);
  stopWatch();
  stopWatch = watchPosition(p => {
    // (One handed over late, minutes old (an iPhone back from the background): not where you are, nor the map's.)
    if (p.at != null && Date.now() - p.at > 30_000) return;
    ctx.here = { ...p, at: p.at ?? Date.now() };
    drawMe(ctx.here);
    if (following && !navFull()) map.setView(p.lat, p.lon, undefined, aboveDy(), aboveDx());
  });
}

// ---- What's on the map ---------------------------------------------------------------------------

let idleTimer = 0;
function idle() {
  clearTimeout(idleTimer);
  // (Navigating: zoomed past the line for counts, or back out: drawn again.)
  const n = navFull() ? navNow() : null;
  if (n && lookBare != null && navLook(n.plan, n.i).bare !== lookBare) drawPlan(n.plan, { fit: false, lit: n.i });
  idleTimer = setTimeout(drawLayers, 250);
  // (Zoomed: the trip's marks sorted out again for the new size.)
  if (planMarks.length && map.zoom() !== planZoom) setPlanMarks(planMarks);
  const c = map.center();
  writeJson(VIEW_KEY, { lat: c.lat, lon: c.lon, z: map.zoom() });
}
const inView = (b, p, pad = 0.002) => p.lat >= b.s - pad && p.lat <= b.n + pad && p.lon >= b.w - pad && p.lon <= b.e + pad;
const closest = (list, c, n) => list.map(x => [meters(c.lat, c.lon, x.lat, x.lon), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);

let drawing = 0;
// (Settled once what's in view is drawn, or a newer drawing is: the loading screen waits on it.)
let drawn = Promise.resolve();
function drawLayers() {
  drawn = drawLayersNow();
  return drawn;
}
async function drawLayersNow() {
  const run = ++drawing;
  const jobs = [];
  const b = map.bounds();
  if (!b) return;
  const z = map.zoom();
  const c = map.center();
  const L = ctx.data.layers;
  // Navigating: only the way (its stops and stations are on it); the rest is in the way.
  if (navFull()) {
    for (const k of ['bike', 'bus', 'rail', 'metro', 'places']) map.layer(k).set([]);
    return;
  }
  drawPlaces();
  const city = await ctx.cityOf(c.lat, c.lon);
  if (run !== drawing) return drawn;
  // Looking at a trip: no other bikes or bus stops in the way of the way (its
  // own YouBike stations are the plan's: drawPlan).
  if (document.body.classList.contains('ot-planning') && card?.plans) {
    map.layer('bus').set([]);
    map.layer('bike').set([]);
    return;
  }
  // YouBike: the city's stations, the 200 nearest the middle. Weighed by
  // what matters (Orbit-Core docs/DESIGN.md §7): the few nearest you (the
  // middle when you're off the map) and every one at street level show their
  // bikes; the rest are quiet dots, still there and still tappable.
  if (L.bike && z >= 15 && city) {
    jobs.push(cityBikes(city)
      .then(list => {
        if (run !== drawing) return;
        const shown = closest(list.filter(s => inView(b, s)), c, 200);
        // (Counted among what you can see: not under the sheet or the buttons at the top, where
        // you under the sheet put the counts on four stations round a dot nobody could see.)
        const seen = seenBounds(b);
        const me = ctx.here && inView(seen, ctx.here, 0) ? ctx.here : { lat: (seen.n + seen.s) / 2, lon: (seen.w + seen.e) / 2 };
        const near = new Set(z >= BIKE_COUNTS_ZOOM ? shown.map(s => s.uid) : closest(shown.filter(s => inView(seen, s, 0)), me, BIKE_COUNTS_NEAR).map(s => s.uid));
        map.layer('bike').set(shown.map(s => bikeMarker(s, !near.has(s.uid))));
      })
      .catch(() => {}));
  } else map.layer('bike').set([]);
  // Bus stops: around the middle, from a closer zoom.
  if (L.bus && z >= 16) {
    jobs.push(stationsNear(c.lat, c.lon)
      .then(list => run === drawing && map.layer('bus').set(closest(stopGroups(list.filter(s => inView(b, s))), c, 120).flatMap(g => busMarkers(g, z))))
      .catch(() => {}));
  } else map.layer('bus').set([]);
  if (L.rail && z >= 10) {
    jobs.push(railStations()
      .then(list => run === drawing && map.layer('rail').set(list.filter(s => inView(b, s, 0.01) && (s.sys === 'hsr' || z >= 12 || s.cls <= '1')).map(railMarker)))
      .catch(() => {}));
  } else map.layer('rail').set([]);
  if (L.metro && z >= 12) {
    jobs.push(metroSystems([b.s, b.w, b.n, b.e])
      .then(systems => run === drawing && map.layer('metro').set(systems.flatMap(s => s.stations.map(st => ({ st, color: s.lines.find(l => st.lines.includes(l.id))?.color }))).filter(x => inView(b, x.st, 0.005)).map(metroMarker)))
      .catch(() => {}));
  } else map.layer('metro').set([]);
  await Promise.all(jobs);
}

const BIKE_COUNTS_ZOOM = 17;
const BIKE_COUNTS_NEAR = 4;
// The part of the map not covered: below the buttons at the top, above the sheet (its height now),
// right of it when it stands beside the map.
function seenBounds(b) {
  const c = seen();
  if (!c) return b;
  const { p, top, bottom, left, right } = c;
  const lat = y => b.n - (b.n - b.s) * Math.min(1, Math.max(0, y / p.height));
  const lon = x => b.w + (b.e - b.w) * Math.min(1, Math.max(0, x / p.width));
  return { ...b, n: lat(top), s: lat(p.height - bottom), w: lon(left), e: lon(p.width - right) };
}
// A station: its regular bikes, then its 電輔車 after a ⚡ when it has any,
// or, quiet, a dot in its level's colour.
const bikeMarker = (s, dot = false) => {
  const lv = bikeLevel(s);
  if (dot) return { id: `bike:${s.uid}`, lat: s.lat, lon: s.lon, cls: `bike dot ${lv}`, z: 2, kind: 'bike', data: s, html: '<i></i>' };
  return { id: `bike:${s.uid}`, lat: s.lat, lon: s.lon, cls: `bike ${lv}`, z: 3, kind: 'bike', data: s, html: s.ok === false ? `${icon('bike')}<b>${W('停', '–')}</b>` : `${icon('bike')}<b>${s.bikes}</b>${s.ebike ? `<b class="ot-mk-e">${icon('bolt')}${s.ebike}</b>` : ''}` };
};
const busMarker = s => ({ id: `bus:${s.uid}`, lat: s.lat, lon: s.lon, cls: 'bus', z: 2, kind: 'bus', data: s, html: icon('bus') });
// A stop with a side on each side of the street, close in (zoom 17 on): a
// marker for each side (its signs by the way their buses go: stopSides),
// each opening that side's card, only the buses taken there. Further out:
// one, between them, its card every bus under each side's way.
const SIDES_ZOOM = 17;
function busMarkers(group, z) {
  const sides = z >= SIDES_ZOOM ? stopSides(group.group || [group]) : [];
  if (sides.length < 2) return [busMarker(group)];
  return sides.map(s => ({ ...busMarker(s), cls: 'bus side' }));
}
const railMarker = s => ({ id: s.key, lat: s.lat, lon: s.lon, cls: `rail ${s.sys}`, z: 4, kind: s.sys, data: s, html: `${icon(s.sys === 'hsr' ? 'hsr' : 'tra')}<span>${e(shown(s.name))}</span>` });
const metroMarker = ({ st, color }) => ({ id: st.key, lat: st.lat, lon: st.lon, cls: 'metro', z: 4, kind: 'metro', data: st, html: `<i style="--c:${e(color || '#3b82f6')}"></i><span>${e(shown(st.name))}</span>` });

// ---- Taps ----------------------------------------------------------------------------------------

function pick(it) {
  // Your own dot: which way you face. The compass is asked only here (feedback:
  // an iPhone's home-screen app forgets the answer each launch, so asking from
  // 我的位置 put the question up every open); walking, the GPS turns the beam unasked.
  if (it.id === 'me') return void askCompass();
  // Navigating: the map is to look at; a tap opens nothing (it would take the trip's card and its way off the map).
  if (navFull()) return dragged();
  follows(false);
  openCard({ kind: it.kind, item: it.data, lat: it.lat, lon: it.lon, marker: it });
  focusAbove(it);
}
// The tapped stop or station brought to the middle of the map left above
// the sheet (the sheet came up over it), once the sheet has its height.
function focusAbove(p) {
  requestAnimationFrame(() => {
    if (!card || !msheet) return;
    const dy = aboveDy();
    const dx = aboveDx();
    if (dy > 4 || dx) map.focus?.(p.lat, p.lon, dy, dx);
  });
}
// An empty spot: closes the card, or marks the spot (to plan a trip there).
async function tap(pt, hit = null) {
  if (navFull()) return dragged();
  follows(false);
  // (A tap that landed beside a pin is that pin's: it opens its card, not lowers the sheet.)
  if (hit) return pick(hit);
  if (!$('results').hidden) return closeResults();
  if (card) return dismissCard();
  // (The sheet half up: a tap on the map under it lowers it, as Maps does; from its lowest a tap marks the spot.)
  if (msheet.detent !== 'peek') return msheet.set('peek');
  // (For the 除錯紀錄: a tap on no place, nor beside a pin: if it was meant for one, the zoom says how small they were.)
  rec('spot-tap', { z: map.zoom?.() ?? null });
  openCard({ kind: 'point', item: { name: MAP_SPOT, lat: pt.lat, lon: pt.lon }, lat: pt.lat, lon: pt.lon });
  focusAbove(pt);
  try {
    const w = await whereIs(pt);
    if (card?.kind === 'point' && card.lat === pt.lat && w?.town) {
      card.item.name = W([w.town, w.village].filter(Boolean).join(' ') + '附近', `Near ${[w.town, w.village].filter(Boolean).join(' ')}`);
      card.item.sub = w.county || '';
      renderCard();
    }
  } catch {}
}
// One of Google's places: its card at once (the name as Google gives it,
// when it comes), or a station's ours with its live board. The station
// lists, when they aren't in yet, are waited on a moment at most: the place's
// card opens without them, and turns into the station's if one is there
// (feedback: a place's tap "loads slowly").
const STATION_WAIT_MS = 250;
async function googlePlace(p) {
  if (navFull()) return dragged();
  follows(false);
  const station = (async () => {
    const [rail, metro] = await Promise.all([railStations().catch(() => []), metroSystems(p).then(l => l.flatMap(s => s.stations), () => [])]);
    const st = [...rail, ...metro].map(s => [meters(p.lat, p.lon, s.lat, s.lon), s]).sort((a, b) => a[0] - b[0])[0];
    return st && st[0] < 120 ? st[1] : null;
  })();
  const asStation = st => openCard({ kind: st.sys, item: st, lat: st.lat, lon: st.lon });
  const soon = await Promise.race([station, wait(STATION_WAIT_MS).then(() => undefined)]);
  if (soon) return asStation(soon);
  openCard({ kind: 'place', item: { id: p.id, name: '', lat: p.lat, lon: p.lon }, lat: p.lat, lon: p.lon });
  const mine = () => card?.kind === 'place' && card.item?.id === p.id;
  // (Its name asked now, beside the lists still on their way.)
  const details = placeDetails(p.id, { name: true });
  details.catch(() => {});
  if (soon === undefined) {
    const st = await station;
    if (st && mine()) return asStation(st);
  }
  const t0 = Date.now();
  try {
    const d = await details;
    // (For the 除錯紀錄: a place's tap, how long its name took, how far Google's spot was from the tap.)
    rec('place-tap', { ms: Date.now() - t0, off: Math.round(meters(p.lat, p.lon, d.lat ?? p.lat, d.lon ?? p.lon)), z: map.zoom?.() ?? null });
    if (mine()) {
      Object.assign(card.item, { name: d.name || W('這個地點', 'This place'), sub: d.address, lat: d.lat, lon: d.lon });
      renderCard();
    }
  } catch (err) {
    rec('place-tap', { ms: Date.now() - t0, failed: String(err?.message || err).slice(0, 80) });
    if (mine()) {
      card.item.name = W('這個地點', 'This place');
      renderCard();
    }
  }
}

// ---- The card ----------------------------------------------------------------------------------------

let cardTimer = 0;
// The dropped pin of a place or a spot on the map (not a marker's), while its card is open.
let selDrop = null;
// (Taiwan only: a spot or a place outside it, the coast of Fujian beside 金門, isn't one.)
const OUTSIDE = W('只支援台灣（含澎湖、金門、馬祖）的地點', 'Taiwan only (Penghu, Kinmen and Matsu too)');
function openCard(c) {
  if (c.lat != null && !inTaiwan(c.lat, c.lon)) return ctx.status(OUTSIDE);
  const planned = document.body.classList.contains('ot-planning');
  document.body.classList.remove('ot-planning');
  if (planned) setTimeout(drawLayers, 0);
  const { marker: tapped, ...rest } = c;
  // A stop, a station or a bike opened from a list (附近, the search) is its map marker, selected as a tap on it is, not a dropped pin over it.
  const marker = tapped || markerOf(c);
  card = { ...rest, at: Date.now() };
  // A marker tapped shows itself selected; a spot or a place without one gets the pin.
  map.select(marker || null);
  selDrop = marker || c.lat == null ? null : { lat: c.lat, lon: c.lon };
  map.layer('sel').set(selDrop ? [{ id: 'sel', lat: c.lat, lon: c.lon, cls: 'sel', z: 40, html: '<i class="ot-drop-shadow"></i><i class="ot-drop"></i>' }] : []);
  renderCard();
  refreshCard();
}
function markerOf(c) {
  const it = c.item;
  if (!it || it.lat == null) return null;
  if (c.kind === 'bike' && it.uid) return bikeMarker(it);
  // (A bus stop only when it's on the map as it is: stops close together are drawn as one.)
  if (c.kind === 'bus' && it.uid) return map.layer('bus').els?.get(`bus:${it.uid}`)?.it ?? null;
  if ((c.kind === 'tra' || c.kind === 'hsr') && it.key) return railMarker(it);
  if (c.kind === 'metro' && it.key) return metroMarker({ st: it });
  if (c.kind === 'place' && it.pin) return { id: `place:${it.pin}`, lat: it.lat, lon: it.lon };
  return null;
}
// The card's ✕, or a tap on the map beside it: the search that led to it ends too, and the sheet goes
// to its lowest stop, as Maps does (it had come up to half for the card, or was left there).
function dismissCard() {
  closeCard();
  $('q').value = '';
  $('q-clear').hidden = true;
  msheet.set('peek');
}
function closeCard() {
  const planned = document.body.classList.contains('ot-planning');
  card = null;
  selDrop = null;
  document.body.classList.remove('ot-planning');
  // (The bikes and stops a trip hid: back.)
  if (planned) drawLayers();
  clearInterval(cardTimer);
  $('card').hidden = true;
  $('card').className = 'ot-card';
  tripOpen();
  map.layer('sel').set([]);
  map.select(null);
  map.lines('plan', []);
  planDraw++;
  setPlanMarks([]);
}
// A card that couldn't be drawn is never left open with nothing in it: the
// sheet showed only its handle, the search and the shelves hidden behind an
// empty card, and a ride opened again (its card drawn first) never went on:
// feedback, back on a YouBike trip with stops, its kept bike's card
// reading the stops a reopened trip doesn't carry. What failed goes to 除錯紀錄.
function renderCard() {
  // (A quiet card stays unseen: goBest shows it only when nothing was found.)
  if (card?.quiet) return;
  try {
    drawCard();
  } catch (err) {
    rec('error', { where: 'transit card', kind: card?.kind || '', message: String(err?.message || err).slice(0, 160) });
    if (!$('card').textContent.trim()) {
      try {
        closeCard();
      } catch {
        card = null;
        $('card').hidden = true;
      }
    }
  }
}
// The card's live part, again every 20 s while it's open.
function refreshCard() {
  clearInterval(cardTimer);
  const load = async () => {
    if (!card) return clearInterval(cardTimer);
    const c = card;
    try {
      if (c.kind === 'bike') {
        const city = await ctx.cityOf(c.lat, c.lon);
        const list = await cityBikes(city);
        c.live = list.find(s => s.uid === c.item.uid) || c.item;
      } else if (c.kind === 'bus') {
        // Every bus through the stop (both sides of the street), once each way.
        const all = await stationEta(c.item.group || [c.item]);
        const seen = new Set();
        // Which way each goes (往 the route's last stop that way).
        const routes = new Map((await Promise.all([...new Set(all.map(r => r.city))].map(ct => cityRoutes(ct).catch(() => [])))).flat().map(r => [r.uid, r]));
        c.live = all
          .filter(r => !seen.has(`${r.routeUID}|${r.dir}`) && seen.add(`${r.routeUID}|${r.dir}`))
          .map(r => ({ ...r, toward: (Number(r.dir) === 1 ? routes.get(r.routeUID)?.from : routes.get(r.routeUID)?.to) || '' }));
        // No bus on its way: the timetable's next there, as 交通 and 查時刻
        // say it (kept on the card: its refreshes don't ask again).
        c.planned ||= new Map();
        const todo = c.live.filter(r => !(r.status === 0 && r.sec != null) && !c.planned.has(plannedKey(r)));
        for (const r of todo) c.planned.set(plannedKey(r), null);
        if (todo.length) Promise.all(todo.map(r => plannedAt(r, c.item).then(p => c.planned.set(plannedKey(r), p), () => {}))).then(() => card === c && renderCard());
      }
      else if (c.kind === 'place' || c.kind === 'point') c.live = await aroundPlace(c);
      else if (c.kind === 'tra') c.live = await traBoard(c.item.id);
      else if (c.kind === 'hsr') c.live = await hsrBoard(c.item.id);
      else if (c.kind === 'metro') {
        // The station's whole group (台北車站's BL12 and R10), each line's trains.
        c.group ||= await stationGroup(c.item);
        c.live = { boards: await loadBoards(c.group.list), lines: c.group.lines };
      }
      else return;
      c.error = '';
    } catch (err) {
      c.error = errorText(err);
    }
    if (card === c) renderCard();
  };
  load();
  if (card && card.kind !== 'plans') cardTimer = setInterval(whileSeen(load), liveMs());
}
// A place's or a spot's card: the buses due at the stops by it and the YouBike
// stations beside it (feedback: the card was its name, 路線 and ☆ over
// half a sheet of nothing). Distances are from the place, not from you.
const AROUND_M = 450;
// A place's or a spot's card: the YouBike stations near it, nothing else
// (feedback: its nearby bus stops "unhelpful"; no TDX ask for them either).
async function aroundPlace(c) {
  const lat = c.item.lat ?? c.lat;
  const lon = c.item.lon ?? c.lon;
  const bikes = await bikesAround(lat, lon).catch(() => []);
  return {
    bikes: bikes
      .map(s => ({ ...s, d: meters(lat, lon, s.lat, s.lon) }))
      .filter(s => s.d <= AROUND_M)
      .sort((a, b) => a.d - b.d)
      .slice(0, 5)
  };
}
function aroundHtml(c) {
  const n = c.live;
  // (Nothing yet: none drawn, no "none nearby" before the read is in.)
  if (!n) return '';
  const bikes = nearBikeCards(n.bikes) || `<p class="ot-note">${W('附近沒有 YouBike', 'No YouBike nearby')}</p>`;
  return `<section class="ot-shelf ot-card-around">${kitUI.sectionHeadHtml(W('附近 YouBike', 'YouBike nearby'))}${bikes}</section>`;
}

// A card's place as a trip's end; one of Google's carries its id (Google Maps' own navigation goes to the place itself).
const placeOf = c => ({ name: c.item.name || '', lat: c.item.lat ?? c.lat, lon: c.item.lon ?? c.lon, ...(c.kind === 'place' && (c.item.gid || GOOGLE_ID.test(c.item.id || '')) ? { gid: c.item.gid || c.item.id } : {}) });
// Walking from where you are to a spot: one walk for the strip of nearest
// stations, a card's 距離 and 走過去, and the walk it starts (api walksTo:
// Google's streets). From where you were when it was last asked, until
// you're 50 m from there: every one of them from the same spot, so they
// agree, and Google is asked once each 50 m, not each step. The spot is
// held to a ~40 m grid, so a saved place is the same spot every day and
// the proxy's month-long walks are found there (the exact fix was new at
// each opening, and a phone drifting indoors spent Google's cap).
let anchor = null;
const fromHere = h => {
  // (The grid is the planner's too, planner.mjs spotOf: a plan from here finds these walks.)
  if (!anchor || meters(anchor.lat, anchor.lon, h.lat, h.lon) > 50) anchor = spotOf(h);
  return anchor;
};
const walkKnown = (h, p) => walkKnownAt(fromHere(h), p);
const walkFrom = (h, p, { line = false } = {}) => walkTo(fromHere(h), p, { line }).catch(() => null);
const walksFrom = (h, list) => walksTo(fromHere(h), list).catch(() => list.map(() => null));
// A trip that's only a walk from where you are says what the strip and the
// card say for it (the planner's own walk may be from a few metres off, or
// OpenStreetMap's): the one walk, its length and time. (`walkHereNow`: only
// what's known already.)
const onlyWalkHere = p => ctx.here && p.legs.length === 1 && p.legs[0].mode === 'walk' && p.legs[0].from?.lat != null && meters(ctx.here.lat, ctx.here.lon, p.legs[0].from.lat, p.legs[0].from.lon) < 50;
const asWalk = (p, w) => {
  const l = p.legs[0];
  return w ? finish({ ...p, legs: [{ ...l, dist: w.dist, dur: w.sec, arr: l.dep + w.sec * 1000 }] }) : p;
};
const walkHereNow = plans => plans.map(p => (onlyWalkHere(p) ? asWalk(p, walkKnown(ctx.here, p.legs[0].to)) : p));
async function walkHere(plans) {
  const ws = await Promise.all(plans.map(p => (onlyWalkHere(p) ? Promise.race([walkFrom(ctx.here, p.legs[0].to), wait(1500)]) : null)));
  return plans.map((p, k) => (ws[k] ? asWalk(p, ws[k]) : p));
}
// To a stop (or a bike station) on foot or by YouBike only, navigated at once.
function goThere(c, opts) {
  const b = goButtons(c, opts);
  return b ? `<div class="ot-go-there">${b}</div>` : '';
}
function goButtons(c, { bike = true } = {}) {
  const h = ctx.here;
  if (!h) return '';
  const d = meters(h.lat, h.lon, c.lat, c.lon);
  if (d < 40 || d > 8000) return '';
  const w = walkKnown(h, c);
  if (!w) walkFrom(h, c).then(x => x && card === c && renderCard());
  const walkMin = Math.max(1, Math.round((w ? w.sec : walkSec(d)) / 60));
  return `<button class="q-btn" type="button" data-card="walk-there">${icon('walk')} ${W('走過去', 'Walk')} · ${walkMin} ${W('分', 'min')}</button>${bike && d > 600 ? `<button class="q-btn" type="button" data-card="bike-there">${icon('bike')} ${W('騎 YouBike', 'YouBike')}</button>` : ''}`;
}
async function directTo(c, mode) {
  const h = await ctx.locate();
  if (!h) return ctx.status(W('需要你的位置：請在設定允許定位', 'Needs your location: allow it in Settings'));
  const from = { name: HERE, lat: h.lat, lon: h.lon };
  const to = { name: c.item.name || W('目的地', 'Destination'), lat: c.lat, lon: c.lon };
  const now = Date.now();
  let legs;
  if (mode === 'walk') {
    // (The walk its button said: walkFrom.)
    const w = await walkFrom(h, to, { line: true });
    const { dist, sec: dur } = w || walkGuess(meters(h.lat, h.lon, c.lat, c.lon));
    legs = [{ mode: 'walk', from, to, dist, dur, dep: now, arr: now + dur * 1000, poly: w?.poly, fmt: '', road: Boolean(w?.poly) }];
  } else {
    const city = await ctx.cityOf(h.lat, h.lon);
    const bikes = city ? await cityBikes(city).catch(() => []) : [];
    legs = bikeTrip(from, to, bikes, now, { first: true, prefer: ctx.data.prefs.ebike === true });
    if (!legs) return ctx.status(W('附近沒有 YouBike 站', 'No YouBike dock nearby'));
  }
  showPlan(finish({ src: mode, legs, tags: [] }), from, to);
}
function actions(c, { pin = true, more = '' } = {}) {
  const pinned = ctx.data.places.find(p => meters(p.lat, p.lon, c.lat, c.lon) < 30);
  return `<div class="ot-card-acts">
    <button class="q-btn primary" type="button" data-card="go">${icon('route')} ${W('路線', 'Directions')}</button>
    ${more}${pin ? (pinned ? `<button class="q-btn on" type="button" data-card="edit-pin" data-id="${e(pinned.id)}" aria-label="${W('已釘選', 'Pinned')}">${icon('star')}</button>` : `<button class="q-btn" type="button" data-card="pin" aria-label="${W('釘選', 'Pin')}">${icon('star')}</button>`) : ''}
  </div>`;
}
// A card's head: the colour tile of what it is, its name, a small line (what, how far).
const KIND_TILE = { bike: ['bike', COLOR.bike], bus: ['bus', COLOR.bus], tra: ['tra', COLOR.tra], hsr: ['hsr', COLOR.hsr], metro: ['metro', COLOR.metro], place: ['pin', COLOR.place], point: ['pin', COLOR.place] };
function head(title, sub, kind) {
  // (Walking, by the streets once known: what 走過去 and the strip say.)
  const d = ctx.here && card ? distText(walkKnown(ctx.here, card)?.dist ?? meters(ctx.here.lat, ctx.here.lon, card.lat, card.lon)) : '';
  const [g, c] = KIND_TILE[kind] || KIND_TILE.place;
  return `<div class="ot-card-head">${kind === 'bike' ? bikeTile() : tile(g, c)}<div class="ot-card-title"><h2 class="q-fit-wrap">${e(title)}</h2><p class="q-fit-wrap">${[sub, d].filter(Boolean).map(e).join(' · ')}</p></div><button class="q-close" type="button" data-card="close" aria-label="${W('關閉', 'Close')}">×</button></div>`;
}

function drawCard() {
  const box = $('card');
  if (!card) return;
  box.hidden = false;
  const c = card;
  const err = c.error ? `<p class="ot-note bad">${e(c.error)}</p>` : '';
  let html = '';
  if (c.kind === 'bike') {
    const s = c.live || c.item;
    html = `${head(s.name, s.kind, 'bike')}
      <section class="q-focus ot-bike-now">
        ${bikeStats(s)}
        ${s.ok === false || s.cap || s.at ? `<span class="q-focus-sub ot-card-tags">${s.ok === false ? `<span class="q-tag red">${W('暫停營運', 'Closed')}</span> ` : ''}${[s.cap ? W(`共 ${s.cap} 柱`, `${s.cap} docks`) : '', s.at ? ago(s.at) : ''].filter(Boolean).map(e).join(' · ')}</span>` : ''}
      </section>
      ${err}${rentButtons(c)}${actions(c)}`;
  } else if (c.kind === 'bus') {
    const s = c.item;
    const live = Array.isArray(c.live) ? c.live : null;
    // Both sides of the street on one card (from further out): each side's
    // buses under its way (往北), the nearer bus first within it.
    const sides = (s.group?.length || 0) > 1 ? stopSides(s.group) : [];
    const sideOf = r => (sides.length > 1 ? Math.max(0, sides.findIndex(x => x.group.some(st => st.uid === r.st?.uid))) : 0);
    const rowsHtml = live
      ? live
          .map(r => ({ r, t: busWhen(r, c.planned?.get(plannedKey(r))), side: sideOf(r) }))
          .sort((a, b) => a.side - b.side || (a.r.sec ?? 1e9) - (b.r.sec ?? 1e9))
          .map(({ r, t, side }, i, all) => {
            const heading = sides.length > 1 && (i === 0 || all[i - 1].side !== side) ? `<p class="ot-eta-side">${e(BEARING[sides[side].bearing] || W('另一側', 'Other side'))}</p>` : '';
            const al = alertFor(r.st || s, r.routeUID, r.dir);
            return `${heading}<div class="ot-strip">${strip({ no: r.route, main: r.toward ? `${W('往', 'to')} ${e(shown(r.toward))}` : '', eta: { ...t, sub: al ? W(`${al.min} 分前提醒你`, `alert ${al.min} min before`) : t.sub }, attrs: `data-route="${e(r.route)}" data-city="${e(r.city)}" data-route-uid="${e(r.routeUID)}" data-stop="${e(r.stopUID)}" data-dir="${r.dir}"` })}<button class="q-icon-btn ot-bell ot-strip-act${al ? ' on' : ''}" type="button" data-alert="${e(JSON.stringify({ uid: (r.st || s).uid, routeUID: r.routeUID, route: r.route, dir: r.dir, stop: r.stopUID }))}" aria-label="${W('到站提醒', 'Arrival alert')}">${icon('bell')}</button></div>`;
          })
          .join('') || emptyNote(W('現在沒有公車資料', 'No buses right now'))
      : `<div class="q-skel-lines" role="status" aria-label="${W('載入中', 'Loading')}"><i class="q-skel"></i><i class="q-skel"></i></div>`;
    html = `${head(s.name, [sides.length > 1 ? '' : BEARING[s.bearing], s.routes.length ? W(`${s.routes.length} 條路線`, `${s.routes.length} routes`) : ''].filter(Boolean).join(' · '), 'bus')}${err}<div class="q-rowcard ot-eta-list">${rowsHtml}</div>${goThere(c)}${actions(c)}`;
  } else if (c.kind === 'tra') {
    const s = c.item;
    const list = Array.isArray(c.live) ? c.live.filter(r => r.sched == null || r.sched + r.delay * 60_000 > Date.now() - 60_000).slice(0, 10) : null;
    html = `${head(W(`${s.name}車站`, `${s.en || shown(s.name)} Station`), W('台鐵', 'TRA'), 'tra')}${err}
      <div class="ot-board">${
        list
          ? list.map(r => `<div class="ot-board-row"><span class="ot-time">${e(hm(r.sched))}</span><span class="ot-train"><b>${e(trainKind(r.type))} ${e(r.no)}</b><small>${W('往', 'to')} ${e(shown(r.dest))}${r.platform ? W(` · 第 ${e(r.platform)} 月台`, ` · platform ${e(r.platform)}`) : ''}</small></span><span class="ot-delay ${r.status === 2 ? 'bad' : r.delay ? 'warn' : 'ok'}">${r.status === 2 ? W('取消', 'Cancelled') : r.delay ? W(`晚 ${r.delay} 分`, `${r.delay} min late`) : W('準點', 'On time')}</span></div>`).join('') || `<p class="ot-note">${W('接下來一小時沒有列車。', 'No trains in the next hour.')}</p>`
          : `<div class="q-skel-lines" role="status" aria-label="${W('載入中', 'Loading')}"><i class="q-skel"></i><i class="q-skel"></i></div>`
      }</div>
      ${actions(c, { more: `<button class="q-btn" type="button" data-card="train">${icon('clock')} ${W('時刻', 'Times')}</button>` })}`;
  } else if (c.kind === 'hsr') {
    const s = c.item;
    const list = Array.isArray(c.live) ? c.live : null;
    html = `${head(W(`高鐵${s.name}站`, `HSR ${s.en || shown(s.name)}`), W('台灣高鐵', 'Taiwan High Speed Rail'), 'hsr')}${err}
      <div class="ot-board">${list ? list.map(r => `<div class="ot-board-row"><span class="ot-time">${e(hm(r.dep))}</span><span class="ot-train"><b>${e(r.no)}${W(' 次', '')}</b><small>${W('往', 'to')} ${e(shown(r.dest))}</small></span><span class="ot-delay">${W('', 'in ')}${minsText((r.dep - Date.now()) / 1000)}${W('後', '')}</span></div>`).join('') || `<p class="ot-note">${W('今天已經沒有車了。', 'No more trains today.')}</p>` : `<div class="q-skel-lines" role="status" aria-label="${W('載入中', 'Loading')}"><i class="q-skel"></i><i class="q-skel"></i></div>`}</div>
      ${actions(c, { more: `<button class="q-btn" type="button" data-card="train">${icon('clock')} ${W('時刻', 'Times')}</button>` })}`;
  } else if (c.kind === 'metro') {
    const s = c.item;
    html = `${head(en ? s.en || shown(s.name) : stationTitle(s.name), OPERATORS[s.op] || W('捷運', 'Metro'), 'metro')}${err}${c.group ? `<div class="mm-codes">${codesHtml(c.group.list, c.group.lines)}</div>` : ''}${boardHtml(c.live?.boards || null, c.live?.lines || [])}
      ${actions(c, { more: `<button class="q-btn" type="button" data-card="metro">${icon('metro')} ${W('路網圖', 'Map')}</button>` })}`;
  } else if (c.kind === 'place' || c.kind === 'point') {
    const s = c.item;
    html = `${head(s.name || W('載入中…', 'Loading…'), s.sub || '', 'place')}${err}${actions(c)}${aroundHtml(c)}`;
  } else if (c.kind === 'plans') html = plansHtml(c);
  // Live arrivals can redraw the route options while someone is using the keyboard.
  const focused = document.activeElement;
  const planControl = c.kind === 'plans' && box.contains(focused)
    ? ['data-dep', 'data-plan', 'data-card'].find(attr => focused.hasAttribute(attr))
    : null;
  const controlValue = planControl ? focused.getAttribute(planControl) : '';
  box.innerHTML = html;
  if (planControl) {
    box.querySelector(`button[${planControl}="${CSS.escape(controlValue)}"]`)?.focus({ preventScroll: true });
  }
  // A long station name shrinks to its row (never a second row, never cut).
  fitNumbers([...box.querySelectorAll('.ot-bike-name')]);
  fitStrips(box);
  fitLegs(box);
  // The plans keep most of the map in view: the sheet stays at its half.
  box.classList.toggle('plans', c.kind === 'plans');
  tripOpen();
}

async function cardClick(ev) {
  // A step’s map link opens its map app directly.
  const gm = ev.target.closest('[data-maps]');
  if (gm) return void window.open(gm.dataset.maps, '_blank', 'noopener');
  // 高鐵訂票: 高鐵's own booking, the ride filled in (book.mjs).
  const book = ev.target.closest('[data-book]');
  if (book) return void openBooking(JSON.parse(book.dataset.book), m => ctx.status(m));
  const order = ev.target.closest('button[data-route-order]');
  if (order && card?.kind === 'plans') {
    card.routeOrder = order.dataset.routeOrder;
    if (!sideMode() && msheet.detent !== "large") msheet.set("large");
    renderCard();
    $('card').querySelector('button[data-route-order][aria-pressed="true"]')?.focus({ preventScroll: true });
    return;
  }
  const act = ev.target.closest('[data-card]')?.dataset.card;
  const bell = ev.target.closest('[data-alert]');
  if (bell && card?.kind === 'bus') return alertSheet(card, JSON.parse(bell.dataset.alert));
  // A place's 這裡附近: a YouBike station opens its card, a bus its route (near-ui's rows carry the route as JSON).
  const bk = ev.target.closest('[data-bk]');
  if (bk && card?.live?.bikes) {
    const s = card.live.bikes.find(b => b.uid === bk.dataset.bk);
    return s && arrive({ kind: 'bike', item: s, lat: s.lat, lon: s.lon });
  }
  const routeBtn = ev.target.closest('[data-route]');
  if (routeBtn?.dataset.route.startsWith('{')) {
    const x = JSON.parse(routeBtn.dataset.route);
    return openRoute(ctx, { uid: x.uid, name: x.name, city: x.city }, { stopUID: x.stopUID, dir: x.dir });
  }
  if (routeBtn) {
    const d = routeBtn.dataset;
    return openRoute(ctx, { uid: d.routeUid, name: d.route, city: d.city }, { stopUID: d.stop, dir: Number(d.dir) });
  }
  // Handle the expanded plan’s actions before the route summary.
  if (act === 'nav' && card) return canNav(card.plans?.[card.sel]) && navigate(card.plans[card.sel]);
  if (act === 'pick' && card) return togglePick(card, card.plans?.[card.sel]);
  // Another departure of the same route: that one shown (and opened) on its card.
  const dep = ev.target.closest('[data-dep]');
  if (dep && card?.plans) {
    const j = Number(dep.dataset.dep);
    card.choice = { ...(card.choice || {}), [dep.dataset.lead]: j };
    card.sel = -1;
    selectPlan(j);
    if (ev.detail === 0) $('card').querySelector('.ot-plan.on .ot-dep.on')?.focus({ preventScroll: true });
    return;
  }
  // A step of the trip opened: the map on that step (again: the whole way); its summary: the whole way.
  const stepLi = ev.target.closest('.ot-steps li[data-leg]');
  if (stepLi && card?.kind === 'plans' && card.sel >= 0) return frameStep(Number(stepLi.dataset.leg));
  const planBtn = ev.target.closest('[data-plan]');
  if (planBtn && card?.kind === 'plans' && Number(planBtn.dataset.plan) === card.sel) return frameStep(-1);
  if (planBtn) {
    const index = Number(planBtn.dataset.plan);
    selectPlan(index);
    if (ev.detail === 0) $('card').querySelector(`button[data-plan="${index}"]`)?.focus({ preventScroll: true });
    return;
  }
  // A way of moving on or off for this search (never all of them), and plan again.
  // (The mode toggles themselves: the sheet's own data-mode once matched here, so every tap on a trip's card planned it again and did nothing else.)
  // 偏好電輔車 on or off for this search, and plan again.
  if (ev.target.closest('.ot-mtog[data-ebike]') && card?.kind === 'plans') {
    const next = !(tripEbike ?? ctx.data.prefs.ebike === true);
    tripEbike = next === (ctx.data.prefs.ebike === true) ? null : next;
    return replanCard();
  }
  const mode = ev.target.closest('.ot-mtog[data-mode]');
  if (mode && card?.kind === 'plans') {
    const next = { ...modesNow(), [mode.dataset.mode]: modesNow()[mode.dataset.mode] === false };
    if (!Object.values(next).some(Boolean)) return;
    const same = Object.keys(MODE_CHIP).every(k => next[k] === (ctx.data.prefs.modes[k] !== false));
    tripModes = same ? null : next;
    return replanCard();
  }
  const pickWhen = ev.target.closest('[data-when]');
  if (pickWhen) return setWhen(pickWhen.dataset.when);
  if (!act || !card) return;
  if (act === 'close') return dismissCard();
  // From where you are; the start can be changed on the plan.
  // A new trip: from now (a time picked is for the trip it was picked for, not the next one: 2026-10-12).
  if (act === 'go') {
    when = { by: 'now', at: null };
    return plan(null, placeOf(card));
  }
  if (act === 'pin') return pinSheet(placeOf(card));
  if (act === 'rent-start' || act === 'rent-swap') {
    const s = card.live || card.item;
    startRental(s);
    return ctx.status(act === 'rent-swap' ? W(`換了一台：重新計時${bikeSwap(ctx.data.prefs) ? '，又有 30 分鐘免費' : ''}`, `New bike: timer restarted${bikeSwap(ctx.data.prefs) ? ', 30 more free minutes' : ''}`) : W(`開始計時：${s.name} 借車`, `Timer started: rented at ${s.name}`));
  }
  if (act === 'rent-end') {
    const r = rental();
    endRental();
    return ctx.status(r ? W(`已還車，騎了 ${rentClock(Date.now() - r.at)}`, `Returned after ${rentClock(Date.now() - r.at)}`) : W('已還車', 'Returned'));
  }
  if (act === 'walk-there' || act === 'bike-there') return directTo(card, act === 'walk-there' ? 'walk' : 'bike');
  if (act === 'edit-pin') return ctx.editPlace?.(ev.target.closest('[data-id]').dataset.id);
  // (A trip opened from a list of ways: back to the list.)
  if (act === 'back' && card.kind === 'plans' && card.sel >= 0 && card.plans.length > 1) return selectPlan(card.sel);
  if (act === 'back') return card.back ? openCard(card.back) : closeCard();
  // (With stops: the trip backwards, the last place first.)
  // On board, navigation says, but you aren't: planned from the street.
  if (act === 'not-aboard' && card?.aboard) return plan(null, card.to, { street: true });
  if (act === 'swap') {
    if (card.from?.lat == null) return;
    const all = [card.to, ...(card.then || [])];
    if (all.length === 1) return plan(card.to, card.fromHere ? null : card.from, { swapHere: card.fromHere });
    // From the last place, through the stops in reverse, back to the start (where you are, if it was that).
    const back = [...all.slice(0, -1).reverse(), card.fromHere ? await hereNow() : card.from].filter(x => x?.lat != null);
    return plan(all.at(-1), back[0], { then: back.slice(1) });
  }
  // 加一站: another place after the last; the trip goes on to it once there.
  if (act === 'stop-add') {
    const c = card;
    const pt = await pickPoint(W('加一站：之後再去哪裡', 'Add a stop: where next?'), { onMap: false });
    if (!pt || card !== c || pt.here) return;
    return plan(c.fromHere ? null : c.from, c.to, { then: [...(c.then || []), pt] });
  }
  // A later stop tapped: go there first (it and the first one change places).
  if (act === 'stop-first') {
    const k = Number(ev.target.closest('[data-k]').dataset.k);
    const c = card;
    const rest = [...c.then];
    const [first] = rest.splice(k, 1, c.to);
    return plan(c.fromHere ? null : c.from, first, { then: rest });
  }
  if (act === 'stop-drop') {
    const k = Number(ev.target.closest('[data-k]').dataset.k);
    const c = card;
    return plan(c.fromHere ? null : c.from, c.to, { then: c.then.filter((_, i) => i !== k) });
  }
  if (act === 'edit-from' || act === 'edit-to') {
    const c = card;
    const pt = await pickPoint(act === 'edit-from' ? W('從哪裡出發', 'From where?') : W('要去哪裡', 'Where to?'), { here: true });
    if (!pt || card !== c) return;
    if (pt.map) {
      const spot = await pickOnMap(act === 'edit-from' ? W('移動地圖，把出發地放在中間', 'Move the map to put the start in the middle') : W('移動地圖，把目的地放在中間', 'Move the map to put the destination in the middle'), act === 'edit-from' ? c.from : c.to);
      if (card !== c) return;
      if (!spot) return renderCard();
      Object.assign(pt, spot);
    }
    const keepFrom = c.fromHere ? null : c.from;
    if (act === 'edit-from') return plan(pt.here ? null : pt, c.to, { then: c.then });
    return plan(keepFrom, pt.here ? await hereNow() : pt, { then: c.then });
  }
  if (act === 'more') {
    card.more = !card.more;
    return renderCard();
  }
  if (act === 'nav') return navigate(card.plans?.[card.sel]);
  if (act === 'save-trip') {
    const t = tripOf(card);
    return saveTripSheet(card, t ? { edit: t } : {});
  }
  if (act === 'train') {
    ctx.trainFrom = { sys: card.kind, id: card.item.id, name: card.item.name };
    return ctx.goTab('times');
  }
  if (act === 'metro') {
    ctx.metroStation = card.item;
    return ctx.openMetro?.();
  }
}

// 到站提醒: when the bus is this many minutes away, once.
function alertSheet(c, x) {
  const st = (c.item.group || [c.item]).find(s => s.uid === x.uid) || c.item;
  const on = alertFor(st, x.routeUID, x.dir);
  const d = sheet(`${sheetHead(W(`${e(shown(x.route))} 到站提醒`, `${e(shown(x.route))} alert`), e(st.name), tile('bell', COLOR.bus))}
    <h3 class="q-sheet-h">${W('到站前', 'Minutes before')}</h3>
    <div class="ot-alert-min">${[2, 3, 5, 8, 10, 15].map(m => `<button type="button" data-min="${m}" aria-pressed="${on?.min === m}"><b>${m}</b><small>${W('分', 'min')}</small></button>`).join('')}</div>
    ${on ? `<button class="q-btn block ot-sheet-go" type="button" data-off="1">${W('取消提醒', 'Cancel alert')}</button>` : ''}`);
  d.addEventListener('click', ev => {
    const m = ev.target.closest('[data-min]');
    if (m) {
      // (Set: the card says 5 分前提醒你; the toast says it, or why only while the app is open.)
      addAlert({ station: st, routeUID: x.routeUID, route: x.route, dir: x.dir, min: Number(m.dataset.min), stopUID: x.stop }).then(why => ctx.status(why || W(`${x.route} 到站前 ${m.dataset.min} 分鐘會提醒你`, `Alert ${m.dataset.min} min before ${x.route}`)));
    } else if (ev.target.closest('[data-off]')) removeAlert(on.id);
    else return;
    d.shut();
    if (card) renderCard();
  });
}

async function hereNow() {
  const h = await ctx.locate();
  return h ? { name: HERE, lat: h.lat, lon: h.lon } : null;
}

// Choosing a spot by moving the map under a pin in the middle.
function pickOnMap(text, near) {
  return new Promise(resolve => {
    const box = $('card');
    const wasHidden = box.hidden;
    box.hidden = true;
    document.body.classList.add('ot-picking');
    if (near?.lat != null) map.setView(near.lat, near.lon, Math.max(map.zoom(), 16));
    const bar = document.createElement('div');
    bar.className = 'ot-pickbar';
    bar.innerHTML = `<i class="ot-cross">${icon('pin')}</i><div class="ot-pickbar-box"><p>${e(text)}</p><div class="ot-row"><button class="q-btn" type="button" data-pick="no">${W('取消', 'Cancel')}</button><button class="q-btn primary" type="button" data-pick="ok">${W('用這個位置', 'Use this spot')}</button></div></div>`;
    $('panel-map').append(bar);
    bar.addEventListener('click', ev => {
      const a = ev.target.closest('[data-pick]')?.dataset.pick;
      if (!a) return;
      const c = map.center();
      bar.remove();
      document.body.classList.remove('ot-picking');
      box.hidden = wasHidden;
      resolve(a === 'ok' ? { name: MAP_SPOT, lat: c.lat, lon: c.lon } : null);
    });
  });
}

// ---- The sheet over the map ---------------------------------------------------------------------------

// Its room is the panel above the tab bar (above the shrunk ride's bar while
// one is followed); the large stop leaves the account buttons showing above it.
// On a wide screen (a phone on its side, a tablet, a computer) the sheet is a
// panel at the map's left, as Maps on an iPad; on a tall one (not a phone on
// its side) it is pinned there whole (transit.css: the same two questions).
const NAV_BAR = 74;
const SIDE_Q = '(min-width: 640px)';
const PIN_Q = '(min-width: 640px) and (min-height: 521px)';
const sideMode = () => Boolean(globalThis.matchMedia?.(SIDE_Q).matches);
const pinMode = () => Boolean(globalThis.matchMedia?.(PIN_Q).matches);
// Where a card or a trip sits: at half, the map above it; on a phone on its side the sheet is beside the
// map and half of a short screen hid even the first plan (feedback), so there it opens tall.
const half = () => (sideMode() && !pinMode() ? 'large' : 'medium');
const navBar = () => (document.body.classList.contains('ot-nav-min') ? NAV_BAR : 0);
const sheetRoom = () => $('panel-map').clientHeight - navBar();
const sheetTop = () => {
  const b = $('top-actions')?.getBoundingClientRect();
  // (Beside the map: up to the top. The account buttons sit at the rail's foot there, so they are no measure:
  // on a phone on its side they made the tallest stop 260 px and hid a trip's plans, 2026-11-12.)
  if (sideMode()) return 10;
  return b?.height ? Math.round(b.bottom + 10) : 64;
};
// What covers the map, px in from each of its edges: the buttons at the top and the right, the sheet
// (along the foot on a phone upright, beside the map on a wide screen), the shrunk ride's bar.
function covered() {
  const p = $('panel-map')?.getBoundingClientRect();
  if (!msheet || !p?.height) return null;
  if (sideMode()) {
    const r = $('msheet').getBoundingClientRect();
    return { p, top: 16, bottom: 16 + navBar(), left: r.width ? Math.max(0, Math.round(r.right - p.left)) : 0, right: fabGutter() };
  }
  const top = Math.max(0, ($('top-actions')?.getBoundingClientRect().bottom || 0) + 8 - p.top);
  return { p, top, bottom: msheet.heights()[msheet.detent] + navBar(), left: 0, right: fabGutter() };
}
// Room kept clear when a trip is fitted: clear of the sheet and the buttons.
const fitPad = (m, share) => {
  const c = covered();
  if (c && sideMode()) return { top: c.top + m, bottom: c.bottom + m, left: c.left + m, right: Math.max(m, c.right) };
  return {
    top: 100,
    bottom: (msheet?.heights().medium || Math.round(innerHeight * share)) + 24,
    left: m,
    right: Math.max(m, fabGutter())
  };
};
// How far under the middle of the map the middle of what the sheet leaves in view is, px: a point put
// that high above the middle sits in the middle of the map you can see.
function aboveDy() {
  const c = seen();
  return c ? Math.round((c.bottom - c.top) / 2) : 0;
}
// The part of the map left showing (null: no sheet yet, or too little left to matter).
function seen() {
  const c = covered();
  return c && c.p.height - c.top - c.bottom > 80 && c.p.width - c.left - c.right > 80 ? c : null;
}
// The room the round buttons take at the map's right, px: what is brought to the middle of the map
// is the middle of what they leave (so a pin is never put under ⊙), and a trip is fitted clear of them.
const fabGutter = () => {
  const b = $('fab-locate')?.getBoundingClientRect();
  const p = $('panel-map')?.getBoundingClientRect();
  return b?.width && p?.width ? Math.max(0, Math.round(p.right - b.left + 10)) : 0;
};
// (And left of the middle by half of what covers the right less what covers the left.)
const aboveDx = () => {
  const c = seen();
  return c ? Math.round((c.right - c.left) / 2) : Math.round(fabGutter() / 2);
};
let liftedFor = false;
// The stop the list of ways was at before one was opened (to go back to it when it's closed).
let listDetent = null;
// The sheet holds a trip opened: only it (the fields, the other ways and the options wait behind ‹).
function tripOpen() {
  const on = card?.kind === 'plans' && card.sel >= 0 && Boolean(card.plans?.[card.sel]);
  $('msheet')?.classList.toggle('ot-trip', on);
  if (!on && card?.kind !== 'plans') listDetent = null;
}
// A step of the trip opened, on the map above the sheet (its line, or its two ends); -1 the whole way,
// the end (not a number) where it ends. The step tapped stays lit; tapped again, the whole way.
function frameStep(k) {
  const p = card?.plans?.[card.sel];
  if (!p || !map) return;
  const later = restOf(card, p) || [];
  const legs = [p, ...later].flatMap(q => q.legs);
  const box = $('card');
  const was = box.querySelector('.ot-steps li.lit');
  const li = Number.isFinite(k) && k >= 0 ? box.querySelector(`.ot-steps li[data-leg="${k}"]`) : Number.isNaN(k) ? box.querySelector('.ot-steps li.end') : null;
  was?.classList.remove('lit');
  if (msheet.detent !== half()) msheet.set(half());
  const end = (later.at(-1) || p).legs.at(-1)?.to;
  const whole = () => legs.flatMap(l => legPath(l).map(([lat, lon]) => ({ lat, lon })));
  if (!li || li === was) return void map.fit(whole(), fitPad(30, 0.5));
  li.classList.add('lit');
  if (Number.isNaN(k)) return end?.lat != null && map.setView(end.lat, end.lon, 17, aboveDy(), aboveDx());
  const l = legs[k];
  const pts = legPath(l).map(([lat, lon]) => ({ lat, lon }));
  for (const x of [l.from, l.to]) if (x?.lat != null) pts.push({ lat: x.lat, lon: x.lon });
  if (pts.length) map.fit(pts, fitPad(40, 0.5));
}
let backToPeek = false;
function buildSheet() {
  msheet = persistentSheet($('msheet'), {
    head: $('ms-head'),
    body: $('ms-body'),
    grab: $('ms-grab'),
    room: sheetRoom,
    top: sheetTop,
    pinned: pinMode,
    // (A trip opened sits at half, its steps scrolling there, the map above showing its route.)
    scrolls: d => d === 'large' || (d === 'medium' && $('msheet').classList.contains('ot-trip')),
    onChange: d => {
      // (Down from large, the keyboard goes: the field is no longer the thing.)
      if (d !== 'large' && document.activeElement === $('q')) $('q').blur();
      // You, followed: kept in the middle of the map you can see as the sheet moves.
      if (following && !navFull() && ctx.here && d !== 'large') map?.setView(ctx.here.lat, ctx.here.lon, undefined, aboveDy(), aboveDx());
    }
  });
  home = createHome($('home'), ctx, homeActs());
  // One thing in the sheet at a time: the shelves, the search's results or a card. What shows follows the
  // two lists' own `hidden` (set where they have always been), so every opening and closing of either is seen.
  const sync = () => {
    const sh = $('msheet');
    const mode = !$('card').hidden ? 'card' : !$('results').hidden ? 'results' : 'home';
    const was = sh.dataset.shows;
    if (mode === was) return;
    sh.dataset.shows = mode;
    $('ms-body').scrollTop = 0;
    // A card sits at half, the map above it showing what was tapped: from the lowest stop it lifts the sheet,
    // from the top (the shelves scrolled up, a nearby YouBike tapped) it lowers it. Closed, it goes to the lowest.
    if (mode === 'card') {
      liftedFor = msheet.detent !== half() || backToPeek;
      backToPeek = false;
      if (msheet.detent !== half()) msheet.set(half());
    } else if (was === 'card') {
      if (liftedFor && msheet.detent === half() && mode === 'home') msheet.set('peek');
      liftedFor = false;
    }
    // (The shelves showing again: read now if their last read is past its 20 s; kept as they were under the card.)
    if (mode === 'home' && was) home?.refresh();
  };
  const mo = new MutationObserver(sync);
  for (const el of [$('card'), $('results')]) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  sync();
  // The keyboard takes the foot of the screen: what scrolls in the sheet stops above it. iPhone also slides
  // the whole page up to show a field it thinks the keyboard hides, which on the map (nothing here scrolls)
  // only pushes the sheet's search off the top: the page is put back each time it moves.
  const vv = globalThis.visualViewport;
  const pinned = () => {
    if (!document.body.classList.contains('tab-map')) return;
    if (scrollY || document.documentElement.scrollTop || document.body.scrollTop || vv?.offsetTop) {
      scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
    if (vv) $('msheet').style.setProperty('--ot-kb', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
  };
  vv?.addEventListener('resize', pinned);
  vv?.addEventListener('scroll', pinned);
  addEventListener('scroll', pinned, { passive: true });
  // (The map's own panel too: no finger scrolls it, but a plan scrolled into
  // view did, and navigation then started with the map and its card half off
  // the top over a blank screen.)
  $('panel-map').addEventListener('scroll', ev => ev.target === $('panel-map') && $('panel-map').scrollTop && ($('panel-map').scrollTop = 0), { passive: true });
  home.start();
  home.draw();
}
// What the shelves' taps do: each opens what already opens it.
function homeActs() {
  const placeEnd = p => ({ name: p.name, lat: p.lat, lon: p.lon, ...(p.gid ? { gid: p.gid } : {}) });
  return {
    // 常用: a trip there from here.
    place(p) {
      if (!p) return;
      when = { by: 'now', at: null };
      plan(null, placeEnd(p));
    },
    // ＋ (or 家 / 公司 not set yet): where it is first, typed (or 目前位置, or on the map), then its name.
    add: kind => addPlace(kind),
    // 建議: the saved trip's plan (or all its ways), the pinned bus's route, the pinned train's times.
    trip(x) {
      const { w, plan: p } = x;
      if (!p) return ctx.openTrip(w.from, w.to, { at: w.at, by: w.by });
      const l0 = p.legs[0]?.from;
      showPlan(p, w.from || { name: HERE, lat: l0?.lat, lon: l0?.lon }, w.to);
    },
    bus: x => openRoute(ctx, { uid: x.it.routeUID, name: x.it.route, city: x.it.city }, { stopUID: x.r.stopUID, dir: x.r.dir }),
    train(x) {
      ctx.trainQuery = { from: x.p.from, to: x.p.to };
      ctx.goTab('times');
    },
    bike: s => s && arrive({ kind: 'bike', item: s, lat: s.lat, lon: s.lon }),
    route: x => openRoute(ctx, { uid: x.uid, name: x.name, city: x.city }, { stopUID: x.stopUID, dir: x.dir }),
    // 最近: looked at again, or forgotten (one, or all).
    recent: r => r && chooseResult({ kind: 'trip', name: r.name || MAP_SPOT, lat: r.lat, lon: r.lon, ...(r.gid ? { gid: r.gid } : {}) }),
    delRecent(key) {
      const before = ctx.data.trips;
      ctx.data.trips = ctx.data.trips.filter(x => tripKey(x) !== key);
      ctx.save();
      home.draw();
      ctx.removed(W('已從最近移除', 'Removed from Recent'), 'trips', before, () => home.draw());
    },
    clearRecents() {
      const before = ctx.data.trips;
      ctx.data.trips = [];
      ctx.save();
      home.draw();
      ctx.removed(W('已清除最近', 'Recent cleared'), 'trips', before, () => home.draw());
    }
  };
}

// ---- Search ------------------------------------------------------------------------------------------

let searchSession = '';
// The sheet's stop before the search lifted it, to go back to when it ends.
let searchFrom = null;
function wireSearch() {
  const input = $('q');
  const clear = $('q-clear');
  let timer = 0;
  let ask = 0;
  // Focusing the field lifts the sheet to large (Maps'); its results fill it. At once, not slid: the
  // keyboard comes up as it lands, and iPhone scrolls the page to a field it finds low on the screen.
  input.addEventListener('focus', () => {
    searchSession ||= uid() + uid();
    if (searchFrom == null && msheet.detent !== 'large') searchFrom = msheet.detent;
    msheet.set('large', { animate: false });
    $('q-cancel').hidden = false;
    showResults(input.value);
  });
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    timer = setTimeout(() => showResults(input.value, ++ask), 220);
  });
  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    $('results').hidden = true;
    input.focus();
  });
  // The keyboard put away with nothing typed: the search is over, 取消 goes and the field takes the
  // row again (feedback: it stayed). Something typed keeps it, its results still there.
  // (A press on 取消 keeps the field's focus, so its tap lands before it'd go.)
  input.addEventListener('blur', () => {
    if (!input.value.trim()) $('q-cancel').hidden = true;
  });
  $('q-cancel').addEventListener('mousedown', ev => ev.preventDefault());
  $('q-cancel').addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    closeResults();
  });
  $('map-search').addEventListener('submit', ev => {
    ev.preventDefault();
    $('results').querySelector('[data-res]')?.click();
  });
  $('results').addEventListener('click', ev => {
    const b = ev.target.closest('[data-res]');
    if (b) chooseResult(JSON.parse(b.dataset.res));
  });
  const showResults = async (text, n = ask) => {
    const t = text.trim();
    const box = $('results');
    // Nothing typed: the shelves (your places, what you looked up lately) stay in the sheet.
    if (!t) return void (box.hidden = true);
    box.hidden = false;
    const local = await localMatches(t);
    const draw = remote =>
      (box.innerHTML = uniqueResults([...local, ...(remote || [])]).map(r => resultRow(r)).join('') || (remote ? `<p class="ot-note">${W('找不到符合的地點', 'No matching place')}</p>` : `<p class="ot-note">${W('搜尋中…', 'Searching…')}</p>`));
    draw(t.length >= 2 ? null : []);
    if (t.length < 2) return;
    try {
      const c = ctx.here || map.center();
      const out = await searchPlaces(t, { lat: c.lat, lon: c.lon, session: searchSession });
      if (n === ask) draw(mainFirst(out.items.map(i => ({ kind: i.lat != null ? 'geo' : 'google', id: i.id, name: i.name, sub: i.sub, lat: i.lat, lon: i.lon, dist: i.dist })), t));
    } catch (err) {
      if (n === ask) draw([]);
      ctx.status(errorText(err));
    }
  };
}
// The search ends: its list goes, the sheet back to where it was (not when a
// card is about to take it: `keep`).
function closeResults({ keep = false } = {}) {
  $('results').hidden = true;
  $('q-cancel').hidden = true;
  $('q').blur();
  if (!keep && searchFrom != null && msheet?.detent === 'large' && $('card').hidden) msheet.set(searchFrom);
  searchFrom = null;
}
// One row a place: the same name (台/臺, spaces and brackets aside) once when
// it's the same spot (within 300 m, the same address, or one without a
// place on the map), the first copy kept (yours, then stations, then the
// search's). Feedback: 星城購物中心 listed over and over.
const STATION_KINDS = new Set(['tra', 'hsr', 'metro']);
// The place before its parts: a search's rows by how much they are the place
// asked for, the search's own order kept within each (feedback, 高雄駁二: 駁二藝術特區
// under 高雄駁二藝術特區 大勇區 C5倉庫). A part: a name with more after a space or
// in brackets (… 大勇區 C5倉庫), or a car park, door, warehouse or stop of it.
// Then: a name that starts with what was typed (the city in front aside), then one
// that has it, then the rest.
const CITY = /^(臺|台)?(北|中|南|東)?(新北|桃園|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江|基隆|高雄|臺北|台北|臺中|台中|臺南|台南)(市|縣)?/;
const PART = /(停車場|停車格|出口|入口|出入口|\d+號?門|門口|倉庫|廁所|站牌|月台|服務台|售票處|ATM)$/i;
// (Any case: 桃園sogo finds 遠東SOGO. A branch after a space, 遠東SOGO 中壢店,
// is the place, not a part of it. A shop in it is under it: another brand in
// front of what was typed, JINS遠東SOGO百貨…, or a dash, IKIGAI燒肉專門店-中壢SOGO店,
// feedback: four shops in 中壢 SOGO over SOGO itself.)
export function mainFirst(rows, typed) {
  const core = (String(typed || '').replace(/\s+/g, '').replace(CITY, '') || String(typed || '')).toLowerCase();
  const bare = s => String(s || '').replace(/\s+/g, '').replace(CITY, '').toLowerCase();
  const name = r => String(r.name || '').trim();
  const branch = r => /^\S+\s+\S{1,6}(分)?店$/.test(name(r));
  const part = r => (!branch(r) && /\S\s+.*[一-鿿]/.test(name(r))) || /[(（]/.test(r.name || '') || PART.test(name(r));
  const shop = r => {
    const b = bare(r.name);
    const at = b.indexOf(core);
    return at > 0 && (/[a-z]{2,}/.test(b.slice(0, at)) || /[-－–]/.test(name(r)));
  };
  const tier = r => (part(r) ? 3 : 0) + (shop(r) ? 1 : 0) + (bare(r.name).startsWith(core) ? 0 : bare(r.name).includes(core) ? 1 : 2);
  return rows.map((r, i) => ({ r, i, t: tier(r) })).sort((a, b) => a.t - b.t || a.i - b.i).map(x => x.r);
}
export function uniqueResults(rows) {
  const norm = s => String(s || '').replace(/台/g, '臺').replace(/[\s()（）・·\-]/g, '').toLowerCase();
  const kept = [];
  for (const r of rows) {
    const n = norm(r.name);
    const at = kept.findIndex(k => {
      if ((r.gid && (k.gid === r.gid || k.id === r.gid)) || (r.id && (k.id === r.id || k.gid === r.id))) return true;
      // A station and Google's names for it (台鐵月港車站, 月港火車站, 月港 at
      // its door; feedback: four rows for one station): one, the station's.
      const st = STATION_KINDS.has(k.kind) ? k : STATION_KINDS.has(r.kind) ? r : null;
      const other = st === k ? r : k;
      if (st && !STATION_KINDS.has(other.kind) && Number.isFinite(other.lat) && stationKey(other.name.replace(/^(臺|台)鐵/, '')) === stationKey(st.name.replace(/^(臺|台)鐵/, '')) && meters(st.lat, st.lon, other.lat, other.lon) < 450) return true;
      // (星城購物中心 and 星城購物中心 Big City at the same door: one.)
      const kn = norm(k.name);
      if (kn !== n) return Number.isFinite(k.lat) && Number.isFinite(r.lat) && Math.min(kn.length, n.length) >= 3 && (kn.includes(n) || n.includes(kn)) && meters(k.lat, k.lon, r.lat, r.lon) < 150;
      if (!Number.isFinite(k.lat) || !Number.isFinite(r.lat)) return norm(k.sub) === norm(r.sub) || !k.sub || !r.sub;
      return meters(k.lat, k.lon, r.lat, r.lon) < 300 || (r.sub && norm(k.sub) === norm(r.sub));
    });
    if (at < 0) kept.push(r);
    // The same place twice: its full name kept (遠東星城購物中心, not 星城購物,
    // feedback), in the first one's place; a pinned place stays yours.
    else if (kept[at].kind !== 'place' && !STATION_KINDS.has(kept[at].kind) && norm(r.name).length > norm(kept[at].name).length) kept[at] = { ...r, dist: r.dist ?? kept[at].dist };
  }
  return kept;
}
// An address without its 里 (新竹市示範區示範里示範路1號 -> 新竹市示範區示範路1號): shorter, as Maps says it.
export const shortAddress = s => String(s || '').replace(/([區鄉鎮市])[^\s區鄉鎮路街段巷道里]{1,4}里(?=\S)/, '$1').replace(/(\d)\s+(?=[號樓])/g, '$1');
const resultRow = r =>
  `<button class="ot-res" type="button" data-res="${e(JSON.stringify(r))}"><span class="ot-res-i">${r.kind === 'place' ? icon(PLACE_ICONS[r.icon] || 'pin') : r.kind === 'trip' ? icon('clock') : r.kind === 'tra' ? icon('tra') : r.kind === 'hsr' ? icon('hsr') : r.kind === 'metro' ? icon('metro') : r.kind === 'here' ? icon('locate') : r.kind === 'map' ? icon('layers') : icon('pin')}</span><span class="ot-res-t"><b>${e(shown(r.name))}</b><small>${e([r.dist ? distText(r.dist) : '', shortAddress(r.sub)].filter(Boolean).join(' · '))}</small></span></button>`;

// A sheet to choose a trip's end: 目前位置, your places, stations, Google's
// places. → { name, lat, lon } (here: true for 目前位置), or null.
function pickPoint(title, { here = false, onMap = true } = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => {
      if (v && !v.here && v.lat != null && !inTaiwan(v.lat, v.lon)) return ctx.status(OUTSIDE);
      if (done) return;
      done = true;
      d.shut();
      resolve(v);
    };
    const session = uid() + uid();
    const d = sheet(`${sheetHead(e(title))}
      <form class="ot-pick-form" autocomplete="off"><label class="q-search ot-search-in"><input id="pp-q" type="search" inputmode="search" placeholder="${W('地點、地址、車站', 'Place, address, station')}" enterkeyhint="search"><button class="q-search-clear" type="button" aria-label="${W('清除', 'Clear')}">✕</button></label></form>
      <div class="ot-results ot-pick" id="pp-res"></div>`);
    d.onclosed = () => finish(null);
    const box = d.querySelector('#pp-res');
    const input = d.querySelector('#pp-q');
    const hereRow = (here ? resultRow({ kind: 'here', name: HERE, sub: W('用你現在的位置', 'Where you are now') }) : '') + (onMap && map ? resultRow({ kind: 'map', name: W('在地圖上選', 'Pick on the map'), sub: W('移動地圖，選一個位置', 'Move the map to a spot') }) : '');
    let ask = 0;
    let timer = 0;
    const draw = async () => {
      const n = ++ask;
      const t = input.value.trim();
      const local = await localMatches(t);
      if (n !== ask) return;
      box.innerHTML = `${t ? '' : hereRow}${local.map(resultRow).join('')}${t.length >= 2 ? `<p class="ot-note">${W('搜尋中…', 'Searching…')}</p>` : ''}`;
      if (t.length < 2) return;
      try {
        const c = ctx.here || map?.center() || FALLBACK;
        const out = await searchPlaces(t, { lat: c.lat, lon: c.lon, session });
        if (n !== ask) return;
        const remote = mainFirst(out.items.map(i => ({ kind: i.lat != null ? 'geo' : 'google', id: i.id, name: i.name, sub: i.sub, lat: i.lat, lon: i.lon, dist: i.dist })), t);
        box.innerHTML = uniqueResults([...local, ...remote]).map(resultRow).join('') || `<p class="ot-note">${W('找不到符合的地點', 'No matching place')}</p>`;
      } catch (err) {
        if (n === ask) box.innerHTML = `${local.map(resultRow).join('')}<p class="ot-note bad">${e(errorText(err))}</p>`;
      }
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(draw, 220);
    });
    d.querySelector('form').addEventListener('submit', ev => {
      ev.preventDefault();
      box.querySelector('[data-res]')?.click();
    });
    box.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-res]');
      if (!b) return;
      const r = JSON.parse(b.dataset.res);
      if (r.kind === 'here') return finish({ here: true, name: HERE });
      if (r.kind === 'map') return finish({ map: true, name: MAP_SPOT });
      if (r.kind === 'google') {
        try {
          const p = await placeDetails(r.id, { session });
          return finish({ name: r.name, lat: p.lat, lon: p.lon, gid: r.id });
        } catch (err) {
          return (box.innerHTML = `<p class="ot-note bad">${e(errorText(err))}</p>`);
        }
      }
      if (Number.isFinite(r.lat)) finish({ name: r.name, lat: r.lat, lon: r.lon, ...(r.gid ? { gid: r.gid } : {}) });
    });
    draw();
    input.focus();
  });
}

// Pinned places, recent trips and stations matching (no network).
async function localMatches(t) {
  const norm = s => String(s || '').replace(/台/g, '臺');
  const T = norm(t);
  const places = ctx.data.places.filter(p => !T || norm(p.name).includes(T)).map(p => ({ kind: 'place', icon: p.icon, name: p.name, sub: p.address || W('我的地點', 'My place'), lat: p.lat, lon: p.lon, gid: p.gid }));
  const trips = T ? [] : ctx.data.trips.slice(0, 5).map(x => ({ kind: 'trip', name: x.name || W('最近的目的地', 'Recent destination'), sub: W('最近', 'Recent'), lat: x.lat, lon: x.lon, gid: x.gid }));
  let stations = [];
  if (T) {
    const said = /高鐵/.test(T) ? 'hsr' : /火車|臺鐵|車站$/.test(T) ? 'tra' : /捷運/.test(T) ? 'metro' : null;
    const rail = await railStations().catch(() => []);
    // Metro stations of the systems loaded already and those around you.
    if (ctx.here) await metroSystems(ctx.here).catch(() => []);
    const metro = (await metroSystems().catch(() => [])).flatMap(s => s.stations);
    // Nearest first (星河 before 北竹).
    const c = ctx.here || map?.center();
    stations = [...rail, ...metro]
      .filter(s => stationKey(s.name).includes(stationKey(T)))
      .map(s => ({ s, d: c ? meters(c.lat, c.lon, s.lat, s.lon) : 0, exact: stationKey(s.name) === stationKey(T) }))
      // (The railway the words name first: 月港火車站 is 台鐵's, not 高鐵月港 because it's nearer.)
      .sort((a, b) => b.exact - a.exact || (b.s.sys === said) - (a.s.sys === said) || a.d - b.d)
      .map(x => ({ ...x.s, dist: c ? x.d : null }))
      .slice(0, 6)
      .map(s => ({ kind: s.sys, key: s.key, id: s.id, op: s.op, name: s.sys === 'hsr' ? W(`高鐵${s.name}站`, `HSR ${s.en || shown(s.name)}`) : s.sys === 'tra' ? W(`${s.name}車站`, `${s.en || shown(s.name)} Station`) : stationTitle(s.name), sub: s.sys === 'metro' ? OPERATORS[s.op] : s.sys === 'hsr' ? W('台灣高鐵', 'HSR') : W('台鐵', 'TRA'), lat: s.lat, lon: s.lon, dist: s.dist }));
  }
  return [...places, ...trips, ...stations].slice(0, 12);
}

async function chooseResult(r) {
  // (The card of a place picked from the list sits at half, the map above it showing the place; closed, the sheet goes back to the stop it was searched from.)
  const from = searchFrom;
  closeResults({ keep: true });
  if (msheet.detent === 'large') {
    if (half() !== 'large') msheet.set(half());
    backToPeek = from === 'peek';
  }
  const known = p => {
    ctx.data.trips = rememberTrip(ctx.data.trips, p);
    ctx.save();
  };
  if (Number.isFinite(r.lat) && r.kind !== 'place') known(r);
  $('q').value = r.name;
  $('q-clear').hidden = false;
  if (r.kind === 'google') {
    try {
      const d = await placeDetails(r.id, { session: searchSession });
      searchSession = '';
      known({ name: r.name, lat: d.lat, lon: d.lon, gid: r.id });
      return arrive({ kind: 'place', item: { id: r.id, name: r.name, sub: r.sub || d.address, lat: d.lat, lon: d.lon }, lat: d.lat, lon: d.lon });
    } catch (err) {
      return ctx.status(errorText(err));
    }
  }
  if (r.kind === 'tra' || r.kind === 'hsr' || r.kind === 'metro') {
    const rail = r.kind === 'metro' ? (await metroSystems()).flatMap(s => s.stations) : await railStations();
    const st = rail.find(s => s.key === r.key);
    if (st) return arrive({ kind: st.sys, item: st, lat: st.lat, lon: st.lon });
  }
  arrive({ kind: 'place', item: { name: r.name, sub: r.sub, lat: r.lat, lon: r.lon, gid: r.gid }, lat: r.lat, lon: r.lon });
}
// Going to a place you picked (a search, a pinned place, a station): the map
// stays there, not pulled back to you by the next fix (it was, after a
// relaunch, the first fix coming late, or with 我的位置 still following).
function arrive(c) {
  follows(false);
  centered = true;
  map.setView(c.lat, c.lon, Math.max(map.zoom(), 16));
  openCard(c);
  focusAbove(c);
}

// ---- Pinned places ---------------------------------------------------------------------------------

// On the map at every zoom (their icon and name), a tap opening the place's card, as its chip does.
const placeCard = p => ({ kind: 'place', item: { name: p.name, sub: p.address, lat: p.lat, lon: p.lon, pin: p.id, gid: p.gid }, lat: p.lat, lon: p.lon });
export const placeMarker = p => ({ id: `place:${p.id}`, lat: p.lat, lon: p.lon, cls: 'place', z: 6, kind: 'place', data: placeCard(p).item, html: `<i>${icon(PLACE_ICONS[p.icon] || 'pin')}</i><span>${e(shown(p.name))}</span>` });
function drawPlaces() {
  map?.layer('places').set(navFull() ? [] : ctx.data.places.map(placeMarker));
}

// ---- A YouBike rental timed (rental.mjs) -------------------------------------------------------------

const rentClock = ms => minsText(Math.floor(ms / 60_000) * 60);
// The chip first in the row above the map: how long you've had it; with
// TPASS, the free minutes left (amber the last 5, red past them).
function rentalChip() {
  const r = rental();
  if (!r) return '';
  const ms = Date.now() - r.at;
  const swap = bikeSwap(ctx.data.prefs);
  const left = FREE_MS - ms;
  const cls = swap ? (left <= 0 ? ' over' : ms >= WARN_MS ? ' warn' : '') : '';
  // (As the round buttons beside it: their glass, their height. The bike in
  // YouBike's yellow as on its pins; with TPASS a ring round it, the free
  // half hour running out. feedback: the green-ringed chip didn't look
  // like the app.)
  const min = Math.floor(ms / 60_000);
  const used = Math.max(0, Math.min(1, ms / FREE_MS));
  const ring = swap ? `<svg class="ot-rent-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16.5" pathLength="100"/><circle class="on" cx="18" cy="18" r="16.5" pathLength="100" stroke-dasharray="${(used * 100).toFixed(1)} 100"/></svg>` : '';
  const sub = swap ? (left > 0 ? W(`免費剩 ${Math.ceil(left / 60_000)} 分`, `${Math.ceil(left / 60_000)} min free`) : W('已過 30 分', 'Past 30 min')) : 'YouBike';
  return `<button class="ot-rent-chip${cls}" type="button" data-chip="rental" aria-label="${W(`YouBike 已騎 ${min} 分`, `YouBike, ${min} min`)}"><span class="ot-rent-ic">${ring}${icon('bike')}</span><span class="ot-rent-t"><b>${min}<small>${W('分', 'min')}</small></b><small>${e(sub)}</small></span></button>`;
}
let rentTimer = 0;
function rentalTick() {
  const r = rental();
  const swap = bikeSwap(ctx.data.prefs);
  setBikePush(rentalPush(r, swap));
  clearInterval(rentTimer);
  rentTimer = 0;
  const paint = () => {
    const chip = $('map-chips').querySelector('[data-chip="rental"]');
    const html = rentalChip();
    if (chip && html) chip.outerHTML = html;
    else drawChips();
    const now = rental();
    if (now && swap && !now.warned && Date.now() - now.at >= WARN_MS) {
      markWarned();
      notifyLocal(W('YouBike 已騎 25 分鐘', 'YouBike: 25 minutes'), W('5 分鐘內還車再借一台，下一段仍免費（點地圖上的計時看附近的站）', 'Return and re-rent within 5 minutes to keep riding free (tap the timer for nearby docks).'), `transit:bike:${now.at}`);
    }
  };
  // (The timer first: a notice marked from paint redraws through here.)
  if (r) rentTimer = setInterval(paint, 20_000);
  paint();
}
// A station's card: 走過去 and the timer's button side by side (one row,
// the card not scrolling). Started by the tap, or by navigation reaching a
// bike's ride (nav.mjs rentalStep).
function rentButtons(c) {
  const r = rental();
  const swap = bikeSwap(ctx.data.prefs);
  if (r)
    return `<div class="ot-go-there"><button class="q-btn" type="button" data-card="rent-end">${icon('dock')} ${W('在這裡還車', 'Return here')}</button>${swap ? `<button class="q-btn" type="button" data-card="rent-swap">${icon('bike')} ${W('換一台', 'Swap bike')}</button>` : ''}</div>`;
  // (A closed station: no bike to take there, so no timer to start.)
  const closed = (c.live || c.item)?.ok === false;
  return `<div class="ot-go-there">${goButtons(c, { bike: false })}${closed ? '' : `<button class="q-btn" type="button" data-card="rent-start">${icon('bike')} ${W('借車計時', 'Start timer')}</button>`}</div>`;
}
// The timer's sheet: since when, until when it's free, and (TPASS) the
// stations near you to return it at and take another, the way you're
// going first; one tapped opens on the map.
async function rentalSheet() {
  const r = rental();
  if (!r) return drawChips();
  const swap = bikeSwap(ctx.data.prefs);
  const d = sheet(`${sheetHead(W('YouBike 計時', 'YouBike timer'), e(W(`${hm(r.at)} 借車${r.station?.name ? `・${r.station.name}` : ''}`, `Rented ${hm(r.at)}${r.station?.name ? `・${r.station.name}` : ''}`)))}<div class="ot-rent-body"></div>`);
  const body = d.querySelector('.ot-rent-body');
  let near = [];
  const paint = (loading = false) => {
    const ms = Date.now() - r.at;
    const left = FREE_MS - ms;
    // The free half hour as the card: how long you've had it, till when it's free, and how much of it is gone.
    const now = hero({
      eyebrow: W('已騎', 'Riding for'),
      glyph: 'bike',
      big: `<strong class="q-hc-big">${e(rentClock(ms))}</strong>`,
      sub: !swap ? '' : left > 0 ? W(`免費到 ${hm(r.at + FREE_MS)}・剩 ${rentClock(left + 59_999)}`, `Free until ${hm(r.at + FREE_MS)}・${rentClock(left + 59_999)} left`) : W('已超過免費的 30 分鐘', 'Past the free 30 minutes'),
      body: swap ? `<i class="ot-rent-bar" aria-hidden="true"><i style="width:${Math.min(100, Math.max(2, (ms / FREE_MS) * 100)).toFixed(1)}%"></i></i>` : '',
      color: swap && left <= 0 ? '#ff383c' : swap && ms >= WARN_MS ? '#f97316' : ''
    });
    const docks = !swap
      ? ''
      : `${kitUI.sectionHeadHtml(W('還車再借一台，又有 30 分鐘免費', 'Re-rent for 30 more free minutes'))}${
          loading ? `<p class="ot-note">${W('找附近的站…', 'Finding nearby docks…')}</p>` : near.length ? `<div class="q-rowcard">${near.map(({ s, d: m }) => pickRow({ attrs: `data-rent-st="${e(s.uid)}"`, mark: bikeTile('sm'), title: shown(s.name), small: `${distText(m)}・${W('可借', 'bikes')} ${s.bikes + (s.ebike || 0)}`, value: W(`空位 ${s.ret}`, `${s.ret} docks`) })).join('')}</div>` : `<p class="ot-note">${W('附近沒有可還又可借的站', 'No dock with bikes and space nearby')}</p>`
        }`;
    body.innerHTML = `${now}${docks}<div class="ot-rent-acts"><button class="q-btn tint" type="button" data-rent="swap">${W('換了一台', 'Swapped')}</button><button class="q-btn primary" type="button" data-rent="end">${W('已還車', 'Returned')}</button></div>`;
  };
  paint(swap);
  d.addEventListener('click', ev => {
    const b = ev.target.closest('[data-rent]');
    if (b) {
      d.shut();
      if (b.dataset.rent === 'end') {
        endRental();
        ctx.status(W(`已還車，騎了 ${rentClock(Date.now() - r.at)}`, `Returned after ${rentClock(Date.now() - r.at)}`));
      } else {
        startRental(r.station);
        ctx.status(W(`換了一台：重新計時${swap ? '，又有 30 分鐘免費' : ''}`, `New bike: timer restarted${swap ? ', 30 more free minutes' : ''}`));
      }
      return;
    }
    const st = near.find(x => x.s.uid === ev.target.closest('[data-rent-st]')?.dataset.rentSt)?.s;
    if (st) {
      d.shut();
      arrive({ kind: 'bike', item: st, lat: st.lat, lon: st.lon });
    }
  });
  if (!swap) return;
  try {
    const h = ctx.here;
    const city = h && (await ctx.cityOf(h.lat, h.lon));
    const list = city ? await cityBikes(city).catch(() => []) : [];
    // (Navigating: the way you're going.)
    const n = navNow();
    near = swapDocks(h, list, { toward: n?.plan?.dest || n?.plan?.legs?.at(-1)?.to || null });
  } catch {}
  if (d.open) paint();
}

// The map's top left: the rental timer's chip when a YouBike is out. Your places are the sheet's 常用.
function drawChips() {
  drawPlaces();
  $('map-chips').innerHTML = rentalChip();
  home?.draw();
}

// A new place: where it is, typed as any search (feedback: 家 and ＋ pinned only where you
// stood, nothing to type), 目前位置 or a spot on the map; then the pin sheet names it.
async function addPlace(kind = '') {
  if (ctx.data.places.length >= MAX_PLACES) return ctx.status(W(`最多 ${MAX_PLACES} 個釘選地點`, `Up to ${MAX_PLACES} pinned places`));
  const word = { home: W('家', 'Home'), work: W('公司', 'Work'), school: W('學校', 'School') }[kind] || '';
  const pt = await pickPoint(word ? W(`${word}在哪裡`, `Where is ${word}?`) : W('要釘選哪裡', 'Pin where?'), { here: true });
  if (!pt) return;
  if (pt.here) {
    const h = await hereNow();
    if (!h) return;
    Object.assign(pt, { lat: h.lat, lon: h.lon });
  }
  if (pt.map) {
    ctx.goTab('map');
    const spot = await pickOnMap(W('移動地圖，把地點放在中間', 'Move the map to put the place in the middle'), ctx.here);
    if (!spot) return;
    Object.assign(pt, spot);
  }
  const named = !pt.here && !pt.map && pt.name;
  pinSheet({ name: word || named || '', icon: kind || 'pin', lat: pt.lat, lon: pt.lon, ...(pt.gid ? { gid: pt.gid } : {}) });
}

function pinSheet(p) {
  if (ctx.data.places.length >= MAX_PLACES) return ctx.status(W(`最多 ${MAX_PLACES} 個釘選地點`, `Up to ${MAX_PLACES} pinned places`));
  let iconKey = p.icon in PLACE_ICONS ? p.icon : 'pin';
  const d = sheet(`${sheetHead(W('釘選地點', 'Pin a place'), '', tile('star', COLOR.place))}
    <label class="ot-field"><span>${W('名稱', 'Name')}</span><input id="pin-name" maxlength="20" value="${e(p.name)}" placeholder="${W('家、公司、學校', 'Home, Work, School')}"></label>
    <div class="ot-field"><span>${W('圖示', 'Icon')}</span><div class="q-chips ot-wrap-chips">${Object.entries(PLACE_ICONS).map(([k, v]) => `<button class="q-chip" type="button" data-icon="${k}" aria-pressed="${k === iconKey}" aria-label="${e(iconName(k))}">${icon(v)}</button>`).join('')}</div></div>
    <button class="q-btn primary block ot-sheet-go" type="button" data-save="1">${W('儲存', 'Save')}</button>`);
  d.addEventListener('click', ev => {
    const ic = ev.target.closest('[data-icon]');
    if (ic) {
      iconKey = ic.dataset.icon;
      d.querySelectorAll('[data-icon]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.icon === iconKey)));
      return;
    }
    if (ev.target.closest('[data-save]')) {
      const clean = cleanPlace({ ...p, name: d.querySelector('#pin-name').value.trim() || p.name, icon: iconKey });
      if (!clean) return ctx.status(W('這個位置不在台灣', 'That’s not in Taiwan'));
      ctx.data.places = withPlace(ctx.data.places, clean);
      ctx.save();
      drawChips();
      d.shut();
      if (card) renderCard();
    }
  });
}

function layersSheet() {
  const L = ctx.data.layers;
  const TILE = { bike: ['bike', COLOR.bike], bus: ['bus', COLOR.bus], rail: ['tra', COLOR.tra], metro: ['metro', COLOR.metro] };
  const d = sheet(`${sheetHead(W('地圖圖層', 'Map layers'), '', tile('layers', COLOR.route))}
    <div class="q-rowcard">${Object.entries(LAYERS)
      .map(([k, name]) => `<div class="q-ritem">${k === 'bike' ? bikeTile() : tile(...TILE[k])}<span class="q-ritem-text"><span class="q-ritem-title">${name}</span></span><button class="q-switch" type="button" role="switch" data-sw="${k}" aria-checked="${L[k]}" aria-label="${name}"><i></i></button></div>`)
      .join('')}</div>`);
  d.addEventListener('click', ev => {
    const sw = ev.target.closest('[data-sw]');
    if (!sw) return;
    const k = sw.dataset.sw;
    L[k] = !L[k];
    sw.setAttribute('aria-checked', String(L[k]));
    drawChips();
    drawLayers();
    ctx.save();
  });
}

// ---- Plans: from here (or a chosen start) to a place --------------------------------------------------

let when = { by: 'now', at: null };
// This search's ways of moving (the chips under the time; 交通 → 偏好 is
// only where they start): null until one is changed, kept for the next search.
let tripModes = null;
const modesNow = () => ({ ...ctx.data.prefs.modes, ...(tripModes || {}) });
// 偏好電輔車: this search's too (the ⚡ after the ways of moving), kept for the next;
// null until changed, starting as 偏好's 偏好電輔車 (off unless turned on).
let tripEbike = null;
const ebikeNow = () => (tripEbike ?? ctx.data.prefs.ebike === true) && modesNow().bike !== false;
// The trip on the card planned again as it is (another time, a way of moving
// on or off): its stops after the first and a YouBike kept, kept with it
// (they had gone: a stop added, then 公車 off, was a trip without it).
const replanCard = () => plan(card.fromHere ? null : card.from, card.to, { then: card.then, keep: card.keep, since: card.keep ? card.since : undefined });
// A trip from `from` (null: where you are) to `to`. `opts.swapHere`: the
// trip turned round, ending where you are.
async function plan(from, to, opts = {}) {
  if (!map) {
    pendingTrip = { from, to, opts };
    return;
  }
  // (A ride being navigated goes on, shrunk, while you look; starting another replaces it.)
  if (navFull()) shrinkNav(true);
  const here = !from ? await hereNow() : null;
  const start = from || here;
  const dest = opts.swapHere ? await hereNow() : to;
  let fromPt = start ? { name: start.name || HERE, lat: start.lat, lon: start.lon } : { name: W('選擇出發地', 'Choose a start'), lat: null, lon: null };
  // On a train navigation has you on (aboard.mjs): the trip from it, never
  // from the point on the track (feedback). Only from where you are,
  // leaving now; 不在車上 plans from the street. Never guessed from the fixes
  // alone (feedback: "not reliable as I use it").
  const mayAboard = here && !opts.street && !opts.swapHere && !(opts.then || []).length && when.by === 'now' && !rental();
  const nv = navNow();
  const navLeg = nv?.aboard ? nv.plan.legs[nv.i] : null;
  const onTrain = (navLeg?.mode === 'tra' || navLeg?.mode === 'hsr') && navLeg.train?.no != null ? { sys: navLeg.mode, no: navLeg.train.no } : null;
  const aboard = opts.aboard || (mayAboard && onTrain ? await Promise.race([findAboard(Date.now(), { train: onTrain }), wait(4000).then(() => null)]) : null);
  if (dest && aboard) fromPt = { ...fromPt, name: aboardName({ short: trainShort(aboard.ride) }) };
  if (!dest) return ctx.status(W('需要你的位置：請在設定允許定位', 'Needs your location: allow it in Settings'));
  if (dest.lat != null && !inTaiwan(dest.lat, dest.lon)) return ctx.status(OUTSIDE);
  // `then`: the places after this one, in order (a trip with stops: here to
  // the first, and on from each to the next once there).
  const then = (opts.then || []).filter(x => x?.lat != null).slice(0, MAX_STOPS);
  card = { kind: 'plans', from: fromPt, fromHere: !from, aboard, to: dest, then, keep: Boolean(opts.keep), have: Boolean(opts.keep || rental()), since: opts.since ?? rental()?.at ?? null, lat: dest.lat, lon: dest.lon, plans: null, sel: -1, more: false, back: card?.kind !== 'plans' ? card : card.back, quiet: Boolean(opts.quiet && opts.go) };
  // (Quiet: a trip going on from a stop, planned with no card till it's navigated; goBest.)
  if (!card.quiet) {
    ctx.status('');
    document.body.classList.add('ot-planning');
  }
  renderCard();
  if (!start) {
    if (card.quiet) document.body.classList.add('ot-planning');
    card.quiet = false;
    card.plans = [];
    card.error = W('需要你的位置（請在設定允許定位），或點上面的出發地選一個地點。', 'Needs your location (allow it in Settings), or tap the start above to pick one.');
    return renderCard();
  }
  if (!card.quiet) map.fit([fromPt, dest], fitPad(40, 0.48));
  ctx.data.trips = rememberTrip(ctx.data.trips, dest, { went: true });
  wentTo(dest);
  ctx.save();
  const c = card;
  let out = null;
  try {
    const at = when.by === 'now' ? null : when.at;
    // 指定車次: the trip around that train (ticket.mjs), never another.
    const onTicket = when.by === 'train' && dest.lat != null ? await planTicket(ctx.data, fromPt, dest, when.ticket, { modes: tripModes, ebike: ebikeNow() }) : null;
    // (A saved trip's ways from 交通, as its card ranked them: not found again.)
    const onBoard = onTicket ? null : aboard && dest.lat != null ? await planAboard(ctx.data, aboard, dest, { modes: tripModes, ebike: ebikeNow() }).catch(() => null) : null;
    if (aboard && !onBoard) c.aboard = null;
    // The whole plan before the first show (its second round too: the direct
    // buses, every bus's times, 追公車; steady.mjs `settled`), the skeleton till
    // then (feedback: "the first show is the final result").
    out = onTicket || onBoard || (opts.plans?.length && !then.length ? { plans: opts.plans, sources: {} } : await settled(await planTrip(ctx.data, fromPt, dest, { at, by: when.by === 'arrive' ? 'arrive' : 'depart', modes: tripModes, ebike: ebikeNow(), chase: !opts.noChase })));
    if (aboard && !onBoard) c.from = { ...c.from, name: start.name || HERE };
    c.plans = onBoard || onTicket ? out.plans : await walkHere(out.plans);
    c.choice = {};
    c.sources = out.sources;
    if (out.error && !out.plans.length) c.error = out.error.text || errorText(out.error);
  } catch (err) {
    c.error = errorText(err);
    c.plans = [];
  }
  // (A way whose bus is gone before you're at its stop: set aside before the
  // first show, never taken off after; the stretches after a trip's stops too.)
  if (card === c && c.plans?.length) await Promise.race([dropGone(c, { draw: false }), wait(1500)]);
  if (card === c && (c.then.length || c.have) && c.plans?.length) await Promise.race([(c.restP = planRest(c, { draw: false })), wait(SETTLE_MS)]);
  if (card === c) {
    c.drawn = Boolean(c.plans);
    renderCard();
    // The best plan drawn on the map at once; its steps open with a tap.
    if (c.plans.length) {
      // (The card's first: a saved trip's kept list has gone departures ahead of
      // it, and a way kept leading by steadyLead isn't first in the list.)
      const best = c.plans.filter(p => p.top && p.lead !== false && !p.gone).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0] || c.plans[0];
      drawPlan(best, { fit: false });
      // (Its buses along their stops and its rides along the streets, not straight across town.)
      roadLegs(best, { roads: 'bike' });
    }
    if (opts.nav && c.plans[opts.index || 0]) navigate(c.plans[opts.index || 0]);
    const rest = (c.then.length || c.have) && c.plans.length ? c.restP : null;
    if (opts.go) goBest(c, rest, opts.go);
  }
  // The direct buses and every bus's times, when they took longer than the
  // wait: merged into what's shown (steady.mjs: each way shown keeps its place,
  // rank and labels, only its times new; a new way quietly at the end), the
  // plan open (if one is) kept open, unless a time was picked.
  const joinIn = o => {
    // (And the round after it, with what a slow feed kept back.)
    o?.later?.then(joinIn);
    if (!o?.plans?.length || card !== c || navFull() || Object.keys(c.choice || {}).length) return;
    const open = c.plans[c.sel];
    // (The near stop or the further one by bike, whichever the card showed first, kept: chase.mjs steadyLead.)
    const shownNow = c.plans.filter(p => p !== c.keepPlan);
    c.plans = walkHereNow(steadyPlans(shownNow, steadyLead(o.plans, shownNow)));
    // (The whole-trip YouBike stays where it was: first when it's 推薦.)
    if (c.keepPlan?.tags.includes('推薦')) {
      for (const q of c.plans) q.tags = (q.tags || []).filter(t => t !== '推薦');
      c.plans.unshift(c.keepPlan);
    } else if (c.keepPlan) c.plans.push(c.keepPlan);
    c.sel = open ? (open === c.keepPlan ? c.plans.indexOf(open) : samePlanAt(c.plans, open)) : -1;
    renderCard();
    if (c.sel < 0 && c.plans.length) {
      // (The card's first: a way kept leading by steadyLead isn't first in the list.)
      const best = c.plans.filter(p => p.top && p.lead !== false && !p.gone).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0] || c.plans[0];
      drawPlan(best, { fit: false });
      roadLegs(best, { roads: 'bike' });
    } else if (c.sel >= 0) roadLegs(c.plans[c.sel]); // (The open plan is a new one now: its streets again, kept answers, not a straight line.)
  };
  out?.pending?.then(joinIn);
}

// 編輯行程 while navigating: the recommended way of the new plans (on a
// YouBike already, the one riding it on, once that's worked out) navigated at
// once, the trip it replaces ended; the card left open when nothing came
// (feedback: a stop added, and nothing changed).
async function goBest(c, rest, said) {
  if (c.have) await rest?.catch(() => {});
  if (card !== c) return;
  const ok = (c.plans || []).filter(p => !p.gone && canNav(p));
  const best = ok.find(p => p.tags?.includes('推薦')) || ok[0];
  // (Quiet: nothing found, the card after all, saying so.)
  if (!best && c.quiet) {
    c.quiet = false;
    document.body.classList.add('ot-planning');
    renderCard();
    return ctx.status(W('找不到去下一站的走法', 'No way found to the next stop'));
  }
  if (!best) return ctx.status(W('找不到新的走法，原本的導航還在', 'No new way found; the old directions go on'));
  await navigate(best);
  // (Navigated: the card it came from is an ordinary one again, for 結束 by hand.)
  c.quiet = false;
  ctx.status(said);
}

// A trip with stops: each later stretch planned too, from when the
// recommended way gets you to its start, so every way on the card is the
// whole trip (feedback: planned to the first stop alone, a 3′
// walk was the trip). Navigating, each stretch is planned again once there.
async function planRest(c, { draw = true } = {}) {
  c.rest = [];
  let prev = c.to;
  for (const x of c.then) {
    const rec = c.plans.find(p => p.tags?.includes('推薦')) || c.plans[0];
    const at = chainOn(rec, c.rest)?.at(-1)?.arr || rec.arr;
    let plans = [];
    try {
      const o = await planTrip(ctx.data, prev, x, { at: Math.max(at, Date.now()), by: 'depart', modes: tripModes, ebike: ebikeNow() });
      const later = await lastRound(o);
      plans = later?.plans?.length ? later.plans : o.plans;
    } catch {}
    if (card !== c) return;
    // (A short stretch the planners give no walk for, as the first one gets
    // one from here: the walk, the way when it's that short or nothing else came.)
    const d = meters(prev.lat, prev.lon, x.lat, x.lon);
    if (d <= 1500 && !plans.some(q => q.legs.every(l => l.mode === 'walk'))) plans = [{ ...walkPlan(prev, x, at), top: d <= 500 || !plans.length, lead: true, weak: false, times: [], tags: [] }, ...plans];
    c.rest.push(plans);
    prev = x;
  }
  // One YouBike kept to the last place (locked by each stop, returned only
  // there): a way of its own, among the rest unless it's there sooner than
  // the recommended (or you're on it already: first).
  try {
    const pts = [c.from, c.to, ...c.then];
    const bikes = await bikesOf(pts);
    const first = c.plans.find(p => p.tags?.includes('推薦')) || c.plans[0];
    const k = card === c && keepBike(c.from, [c.to, ...c.then], bikes, c.have ? Date.now() : first.dep, { have: c.have, swap: bikeSwap(ctx.data.prefs), since: c.since ?? Date.now(), prefer: ebikeNow() });
    if (k) {
      const whole = restOf(c, first);
      // (The recommendation unless a stop is far or it's all a short walk: keepWins.)
      // (Found after the card was first shown: it comes in under the ways shown, never over them.)
      const wins = c.have || (!c.drawn && keepWins(k, whole && [first, ...whole]));
      const p = { ...k[0], later: k.slice(1), lead: true, weak: false, times: [], tags: wins ? ['推薦', '全程 YouBike'] : ['全程 YouBike'] };
      p.top = wins || !whole || k.at(-1).arr < (whole.at(-1) || first).arr;
      c.keepPlan = p;
      if (wins) for (const q of c.plans) q.tags = (q.tags || []).filter(t => t !== '推薦');
      if (wins) {
        c.plans.unshift(p);
        if (c.sel >= 0) c.sel++;
      } else c.plans.push(p);
    }
  } catch {}
  if (card !== c || !(draw || c.drawn)) return;
  renderCard();
  drawPlan(c.plans[c.sel >= 0 ? c.sel : 0], { fit: false });
  // (The stretches after the stops on their roads too, as the first one's.)
  roadLegs(c.plans[c.sel >= 0 ? c.sel : 0], { roads: c.sel >= 0 ? true : 'bike' });
}
// A way on a card with stops, the whole trip: its later stretches (null
// while they're being planned, or nothing gets there).
const restOf = (c, p) => (p.keep ? p.later : c?.then?.length && c.rest?.length === c.then.length ? chainOn(p, c.rest) : null);
// How the stretches after a stop are planned: one planned by an older way is
// planned again when a trip under way is opened (raise it with a change to
// how they're planned: 2, 2026-11-07, YouBike stations by the roads).
const PLAN_V = 2;
const laterNow = later => (later ? Object.assign(later.map(q => ({ ...q, planV: PLAN_V })), later.short != null ? { short: later.short } : {}) : null);
// Stretches planned in for the trip under way, and drawn on their roads at once
// (navLater only redraws the cards: the map kept them straight until the next step).
function laterIn(later, opts) {
  navLater(laterNow(later), opts);
  const n = navNow();
  if (n && navFull() && !n.min) navDraw(n.plan, n.i);
}
// What a trip under way is planned on with (nav-edit.mjs).
const bikesOf = async pts => {
  const cities = [...new Set(await Promise.all(pts.map(x => ctx.cityOf(x.lat, x.lon))))].filter(Boolean);
  return (await Promise.all(cities.map(x => cityBikes(x).catch(() => [])))).flat();
};
const navDeps = () => ({
  ask: (from, to, at) => planTrip(ctx.data, from, to, { at: Math.max(at, Date.now()), by: 'depart', modes: tripModes, ebike: ebikeNow(), chase: false }),
  keep: async (from, places, at) => keepBike(from, places, await bikesOf([from, ...places]), at, { have: true, swap: bikeSwap(ctx.data.prefs), since: rental()?.at ?? at, prefer: ebikeNow() }),
  ebike: ebikeNow(),
  hereName: HERE
});
// The stretch after the stop ahead, ready before you're there: planned where it's missing (a read that
// failed, its places just changed, an older app's plan) or isn't for how you'll leave (停著 or 還車
// answered the other way than planned), a minute apart till it's there (12-29: found only on
// arriving, the trip stopped to plan what it could have had long before).
let fillBusy = false;
let fillAt = 0;
let fillFor = '';
async function laterFill() {
  const p = navNow()?.plan;
  if (!p?.then?.length || fillBusy) return;
  const parked = parkedAt(p);
  if (nextStretch(p, parked, Date.now(), PLAN_V)) return;
  const sig = () => JSON.stringify([parkedAt(p), p.dest, p.then]);
  const key = sig();
  if (key === fillFor && Date.now() - fillAt < 60_000) return;
  [fillBusy, fillFor, fillAt] = [true, key, Date.now()];
  const later = await laterOf(p, { ...navDeps(), parked }).catch(() => null);
  fillBusy = false;
  if (navNow()?.plan !== p) return;
  if (sig() !== key) return laterFill();
  if (later?.length) laterIn(later, { replace: true });
}

// 出發時間 / 抵達時間: a day (today, tomorrow…) and a time, for this trip
// (its other ways of moving, its stops, turned round); a new trip is from
// now (feedback: a test in the afternoon had the next trip planned for a time
// picked earlier, a bus long gone and no live times). A time already past today
// means tomorrow's.
function setWhen(kind) {
  const replan = () => card?.kind === 'plans' && replanCard();
  if (kind === 'now') {
    when = { by: 'now', at: null };
    return replan();
  }
  // The one chip: which of the three.
  if (kind === 'menu') {
    const m = sheet(`${sheetHead(W('什麼時候', 'When'))}<div class="ot-when-menu">${[['now', W('現在出發', 'Leave now')], ['depart', W('指定出發時間', 'Leave at…')], ['arrive', W('指定抵達時間', 'Arrive by…')], ['train', W('指定車次', 'My train…')]].map(([k, t]) => `<button class="q-btn${(when.by === k) ? ' primary' : ''}" type="button" data-pick-when="${k}">${t}</button>`).join('')}</div>`);
    m.addEventListener('click', ev => {
      const b = ev.target.closest('[data-pick-when]');
      if (!b) return;
      m.shut();
      setWhen(b.dataset.pickWhen);
    });
    return;
  }
  if (kind === 'train') return ticketSheet();
  const base = when.at && when.at > Date.now() ? when.at : Date.now() + 15 * 60_000;
  const today = tw().date;
  let date = tw(base).date;
  const d = sheet(`${sheetHead(kind === 'arrive' ? W('抵達時間', 'Arrive by') : W('出發時間', 'Leave at'))}
    <div class="ot-field ot-when-day"><span>${W('日期', 'Date')}</span><div class="ot-when-strip"></div></div>
    <label class="ot-field ot-when-time"><span>${W('時間', 'Time')}</span><input id="w-time" type="time" value="${tw(base).hm}"></label>
    <button class="q-btn primary block ot-when-go" type="button" data-ok="1">${W('查詢', 'Search')}</button>`);
  // The day: the family's strip, the coming week (📅 among them).
  const dayRec = {};
  const pick = d2 => {
    date = d2;
    kitUI.dayBar(dayRec, { flat: true, days: kitUI.dayList(today, addDays(today, 6)), current: date, today, onPick: pick });
  };
  pick(date);
  d.querySelector('.ot-when-strip').replaceWith(dayRec.bar);
  d.addEventListener('click', ev => {
    if (!ev.target.closest('[data-ok]')) return;
    const time = d.querySelector('#w-time').value || '08:00';
    let at = twAt(date, time);
    if (at < Date.now() - 5 * 60_000 && date === today) at = twAt(addDays(today, 1), time);
    when = { by: kind, at: Math.max(at, Date.now()) };
    d.shut();
    replan();
  });
}

// 指定車次 (feedback: a ticket bought for a train, 台鐵 or 高鐵): its
// number typed, the day picked, the day's trains with that number listed
// (the timetable the planner already has: no read of its own), each with
// where you'd get on and off (the stops nearest the trip's ends), then
// those two changed if the ticket says otherwise. The trip is planned around it.
// (Short, beside the ways of moving at 320 px: its day and time are the plans' own.)
const ticketText = t => {
  const r = t.rides[0];
  return `${r.sys === 'hsr' ? W('高鐵', 'HSR') : trainKind(r.type)} ${r.no}`;
};
function ticketSheet() {
  const today = tw().date;
  const had = when.by === 'train' ? when.ticket.rides[0] : null;
  let date = had ? tw(had.dep).date : today;
  let chosen = null;
  const d = sheet(`${sheetHead(W('指定車次', 'My train'))}
    <div class="ot-field ot-when-day"><span>${W('日期', 'Date')}</span><div class="ot-when-strip"></div></div>
    <label class="q-search ot-search-in"><input id="tk-no" type="search" inputmode="numeric" enterkeyhint="search" placeholder="${W('車次號碼，例如 128', 'Train number, e.g. 128')}" autocomplete="off" value="${e(had?.no || '')}"></label>
    <div id="tk-list"></div>`, 'ot-ticket-sheet');
  const dayRec = {};
  const list = d.querySelector('#tk-list');
  const input = d.querySelector('#tk-no');
  const ends = () => ({ from: card?.from?.lat != null ? card.from : ctx.here || null, to: card?.to || null });
  const netFor = () => railNetwork(date, { next: false, prev: false });
  const name = (net, key) => {
    const s = net.st.get(key);
    return s ? (s.sys === 'hsr' ? s.name.replace(/^高鐵/, '') : s.name) : key;
  };
  const kind = t => (t.sys === 'hsr' ? W('高鐵', 'HSR') : trainKind(t.type));
  let seq = 0;
  const draw = async () => {
    const q = input.value.trim();
    const my = ++seq;
    if (!q) return (list.innerHTML = '');
    let net;
    try {
      net = await netFor();
    } catch (err) {
      if (my === seq) list.innerHTML = `<p class="ot-note bad">${e(errorText(err))}</p>`;
      return;
    }
    if (my !== seq) return;
    const { from, to } = ends();
    const rows = trainsNumbered(net, q)
      .map(t => ({ t, ka: boardAlight(net, t, from, to) }))
      .filter(x => x.ka);
    if (!rows.length) return (list.innerHTML = `<p class="ot-note">${W('這天沒有這個車次', 'No train with that number that day')}</p>`);
    list.innerHTML = `<div class="q-rowcard">${rows
      .map(({ t, ka }, i) => {
        const [a, b] = [t.stops[ka.k], t.stops[ka.j]];
        return `<button class="q-ritem" type="button" data-tk="${i}">${tile(t.sys, t.sys === 'hsr' ? COLOR.hsr : COLOR.tra, 'sm')}<span class="q-ritem-text"><span class="q-ritem-title">${e(kind(t))} ${e(t.no)}</span><small>${e(name(net, a.st))} ${e(hm(a.dep))} → ${e(name(net, b.st))} ${e(hm(b.arr))}</small></span></button>`;
      })
      .join('')}</div>`;
    list.onclick = ev => {
      const b = ev.target.closest('[data-tk]');
      if (b) stations(net, rows[Number(b.dataset.tk)]);
    };
  };
  // The train picked: where you get on and off (the nearest, to change), then 規劃.
  const stations = (net, { t, ka }) => {
    chosen = { t, k: ka.k, j: ka.j };
    const opt = (lo, hi, at, arr) => t.stops.slice(lo, hi + 1).map((s, i) => `<option value="${lo + i}"${lo + i === at ? ' selected' : ''}>${e(name(net, s.st))} ${e(hm(arr ? s.arr : s.dep))}</option>`).join('');
    const draw2 = () => {
      list.innerHTML = `<div class="q-rowcard"><div class="q-ritem">${tile(t.sys, t.sys === 'hsr' ? COLOR.hsr : COLOR.tra, 'sm')}<span class="q-ritem-text"><span class="q-ritem-title">${e(kind(t))} ${e(t.no)}</span><small>${W('往', 'to ')}${e(shown(String(t.headsign || '').replace(/^往/, '')))}</small></span></div>
        <label class="q-ritem ot-tk-st"><span class="q-ritem-text"><span class="q-ritem-title">${W('上車', 'Board at')}</span></span><select id="tk-k">${opt(0, t.stops.length - 2, chosen.k, false)}</select></label>
        <label class="q-ritem ot-tk-st"><span class="q-ritem-text"><span class="q-ritem-title">${W('下車', 'Get off at')}</span></span><select id="tk-j">${opt(chosen.k + 1, t.stops.length - 1, chosen.j, true)}</select></label></div>
        <button class="q-btn primary block ot-when-go" type="button" data-tk-go="1">${W('用這班規劃', 'Plan with this train')}</button>`;
    };
    draw2();
    list.onchange = ev => {
      if (ev.target.id === 'tk-k') {
        chosen.k = Number(ev.target.value);
        if (chosen.j <= chosen.k) chosen.j = chosen.k + 1;
        draw2();
      } else if (ev.target.id === 'tk-j') chosen.j = Number(ev.target.value);
    };
    list.onclick = ev => {
      if (!ev.target.closest('[data-tk-go]')) return;
      const r = rideOf(chosen.t, chosen.k, chosen.j);
      // (The stations as found kept picking again when the trip's ends change; a pair changed by hand kept.)
      const auto = chosen.k === ka.k && chosen.j === ka.j;
      when = { by: 'train', at: r.dep, ticket: ticketOf([r], auto) };
      d.shut();
      if (card?.kind === 'plans') return replanCard();
    };
  };
  const pick = d2 => {
    date = d2;
    kitUI.dayBar(dayRec, { flat: true, days: kitUI.dayList(today, addDays(today, 6)), current: date, today, onPick: pick });
    if (dayRec.bar?.isConnected || d.querySelector('.ot-when-strip')) draw();
  };
  pick(date);
  d.querySelector('.ot-when-strip').replaceWith(dayRec.bar);
  input.addEventListener('input', () => draw());
  draw();
  input.focus();
}

const whenDay = at => {
  const n = Math.round((twAt(tw(at).date, '12:00') - twAt(tw().date, '12:00')) / 86_400_000);
  return n === 0 ? '' : n === 1 ? W('明天 ', 'Tmrw ') : n === 2 ? W('後天 ', 'In 2 days ') : `${tw(at).date.slice(5).replace('-', '/')} `;
};
const MODE_CHIP = { bus: W('公車', 'Bus'), tra: W('台鐵', 'TRA'), hsr: W('高鐵', 'HSR'), metro: W('捷運', 'Metro'), bike: 'YouBike' };
function plansHtml(c) {
  const whenText = when.by === 'now' ? W('現在出發', 'Leave now') : when.by === 'train' ? ticketText(when.ticket) : `${when.by === 'arrive' ? W('抵達', 'Arrive') : W('出發', 'Leave')} ${hm(when.at)}`;
  const saved = Boolean(tripOf(c));
  // A bar (back, 路線, ☆, ✕) over the fields, ⇅ beside them as in Maps: the four buttons in the start field's row had left it too short (feedback).
  const top = `<div class="ot-card-head ot-plans-head"><button class="q-icon-btn ot-ph-back" type="button" data-card="back" aria-label="${W('返回', 'Back')}">${icon('back')}</button>
      <h2 class="ot-ph-title">${W('路線', 'Directions')}</h2>
      <button class="q-icon-btn ot-ph-star${saved ? ' on' : ''}" type="button" data-card="save-trip" aria-label="${W('釘選這個行程', 'Pin this trip')}">${icon('star')}</button>
      <button class="q-close ot-ph-close" type="button" data-card="close" aria-label="${W('關閉', 'Close')}">×</button>
      <div class="ot-card-title ot-od"><button type="button" data-card="edit-from" aria-label="${W('改出發地', 'Change start')}"><i class="ot-dot from"></i><span>${e(shown(c.from.name))}</span></button><button type="button" data-card="edit-to" aria-label="${c.then?.length ? W('改第一站', 'Change first stop') : W('改目的地', 'Change destination')}"><i class="ot-dot ${c.then?.length ? 'stop' : 'to'}"></i>${c.then?.length ? '<small class="ot-od-n">1</small>' : ''}<b>${e(c.to.name ? shown(c.to.name) : W('目的地', 'Destination'))}</b></button>${(c.then || [])
        .map((x, k) => `<div class="ot-od-stop"><button type="button" data-card="stop-first" data-k="${k}" aria-label="${W('先去', 'Go first to')} ${e(shown(x.name))}"><i class="ot-dot ${k === c.then?.length - 1 ? 'to' : 'stop'}"></i><small class="ot-od-n">${k + 2}</small><b>${e(x.name ? shown(x.name) : W('地點', 'Place'))}</b></button><button class="ot-od-x" type="button" data-card="stop-drop" data-k="${k}" aria-label="${W('移除這一站', 'Remove this stop')}">×</button></div>`)
        .join('')}${(c.then?.length || 0) < MAX_STOPS ? `<button class="ot-od-add" type="button" data-card="stop-add">${icon('plus')}<span>${W('加一站', 'Add stop')}</span></button>` : ''}</div>
      <button class="q-icon-btn ot-ph-swap" type="button" data-card="swap" aria-label="${W('對調起訖', 'Swap ends')}">${icon('swap')}</button></div>
    ${aboardHtml(c)}<div class="ot-opts"><button class="q-chip ot-when-pick" type="button" data-when="menu" aria-haspopup="dialog">${when.by === 'train' ? `${icon(when.ticket.rides[0].sys)}${e(ticketText(when.ticket))}` : `${icon('clock')}${e(when.by === 'now' ? W('現在出發', 'Leave now') : W(`${whenDay(when.at)}${hm(when.at)} ${when.by === 'arrive' ? '抵達' : '出發'}`, `${when.by === 'arrive' ? 'Arrive' : 'Leave'} ${whenDay(when.at)}${hm(when.at)}`))}`}${icon('down', 'ot-caret')}</button>
      <div class="ot-mtogs" role="group" aria-label="${W('這次搭什麼', 'Modes')}">${Object.entries(MODE_CHIP).map(([k, v]) => `<button class="ot-mtog" type="button" data-mode="${k}" aria-pressed="${modesNow()[k] !== false}" aria-label="${e(v)}" title="${e(v)}">${icon(k)}</button>`).join('')}${modesNow().bike !== false ? `<button class="ot-mtog" type="button" data-ebike aria-pressed="${ebikeNow()}" aria-label="${W('偏好電輔車', 'Prefer e-bikes')}" title="${W('偏好電輔車', 'Prefer e-bikes')}">${icon('bolt')}</button>` : ''}</div></div>`;
  if (!c.plans) return `${top}<div class="ot-plans">${'<div class="ot-plan ot-plan-wait" aria-hidden="true"><i class="ot-skel" style="width:40%"></i><i class="ot-skel" style="width:70%"></i></div>'.repeat(3)}</div><span class="ot-sr">${e(whenText)}</span>`;
  if (!c.plans.length) return `${top}${c.error ? `<p class="ot-note bad">${e(c.error)}</p>` : `<p class="ot-note">${W('找不到大眾運輸方案。', 'No transit route found.')}</p>`}${sourcesNote(c.sources)}`;
  // One row per route: the departure chosen (its best at first), the route's other departures as times to pick.
  const shownAt = i => c.choice?.[i] ?? i;
  const deps = (lead, i) => depChips(c.plans, c.plans[lead].times || [], i, j => `data-dep="${j}" data-lead="${lead}"`);
  // Compact, so several fit the card at once (a phone showed one):
  // the time, the lines, one line of facts. The departures to pick and the
  // steps only on the plan opened; while one is open, the rest are a row each.
  const open = c.sel >= 0;
  const row = (p, i, lead = i, compact = false) => {
    const on = i === c.sel;
    const mini = (open || compact) && !on;
    // With stops: the whole trip, each stretch after its stop's number (the time and the facts all of it).
    const later = restOf(c, p);
    const all = [p, ...(later || [])];
    const arr = all.at(-1).arr;
    const sum = k => all.reduce((a, q) => a + (q[k] || 0), 0);
    // (The price before the walk, which matters less. The line wraps between facts, never inside one: at 320 px it ended in … and the walk was lost; feedback.)
    // (An hour off and more, the line above says when to leave.)
    const departure = sharedNow || p.dep - Date.now() >= 3_600_000 ? '' : leaveText(p);
    const facts = !c.then?.length
      ? [departure, p.ticket ? '' : p.transfers ? W(`轉乘 ${p.transfers} 次`, `${p.transfers} change${p.transfers > 1 ? 's' : ''}`) : W('不必轉乘', 'No changes'), p.fareText || (p.fare ? `NT$${p.fare}` : ''), p.walk > 50 ? W(`步行 ${distText(p.walk)}`, `walk ${distText(p.walk)}`) : '']
      : !later
        ? [departure, W(`後面 ${c.then?.length} 段規劃中…`, `Planning ${c.then?.length} more…`)]
        : [departure, sum('transfers') ? W(`轉乘 ${sum('transfers')} 次`, `${sum('transfers')} changes`) : W('不必轉乘', 'No changes'), sum('fare') ? `NT$${sum('fare')}` : '', sum('walk') > 50 ? W(`步行 ${distText(sum('walk'))}`, `walk ${distText(sum('walk'))}`) : ''];
    // (Nothing gets there from one stop on: said, the time up to it.)
    const short = later?.short != null ? W(`${[c.to, ...c.then][later.short].name || '這一站'}之後找不到方案`, `Nothing found after ${[c.to, ...c.then][later.short].name || 'this stop'}`) : '';
    // With stops, each stretch short so the whole trip is one line: its rides, or its walk or ride all of it.
    // (Two tags at most, 推薦 first: five ran past the card at 320 px; the rest show on the cards beside it.)
    // (Each fact's ・ after it, never before: wrapped, the next line had begun with 「· 步行 230 公尺」; feedback.)
    const chips = q => (c.then?.length ? stretchChips(q) : legChips(q.legs));
    const summaryClass = on ? 'ot-plan-summary' : `ot-plan${mini ? ' mini' : ''}`;
    // (Its colour: the longest ride's, else the YouBike's, else walking's; the first card and an open one are a block of it, feedback "too plain".)
    const main = [...p.legs].sort((a, b) => (isRide(b) - isRide(a)) || (b.mode === 'bike') - (a.mode === 'bike') || (b.dur || 0) - (a.dur || 0))[0];
    const pc = main ? legColor(main) : '';
    return `${on ? '<div class="ot-plan on">' : ''}<button class="${summaryClass}" type="button" data-plan="${i}"${wayStyle(pc) ? ` style="${e(wayStyle(pc))}"` : ''}>
        <div class="ot-plan-top">${picked(c, p) ? `<span class="ot-pinned" title="${W('釘選的方案', 'Pinned route')}">${icon('star')}</span>` : ''}<b class="ot-plan-dur">${e(minsText((arr - p.dep) / 1000))}</b><span class="ot-plan-time"><small>${sharedNow ? W('抵達','Arrive') : e(hm(p.dep)) + ' →'}</small><strong>${e(hm(arr))}</strong></span></div>
        <div class="ot-legs">${all.map((q, k) => `${k ? `<span class="ot-leg-stop" aria-label="${W(`第 ${k} 站`, `Stop ${k}`)}">${k}</span>` : ''}${chips(q)}`).join('')}</div>
        ${mini ? '' : `<div class="ot-plan-sub facts">${[...p.tags.filter(t => t !== 'YouBike' && t !== '電輔車').slice(0, 1).map(t => `<span class="ot-tag${t === '推薦' ? ' best' : t === '即時' ? ' live' : ''}">${t === '推薦' && kitUI.icons?.ai ? `<span class="ot-tag-ai" aria-hidden="true">${kitUI.icons.ai}</span>` : ''}${e(tagText(t))}</span>`), ...facts.filter(Boolean).map(e)].map((h, k, all) => `<span class="ot-plan-fact">${h}${k < all.length - 1 ? ' ·' : ''}</span>`).join(' ')}</div>`}${!mini && short ? `<div class="ot-plan-sub warn">${e(short)}</div>` : ''}${!mini && p.keep ? `<div class="ot-plan-sub">${!c.then?.length ? W('騎著的這台，到這裡還', 'Return the bike you’re on here') : bikeSwap(ctx.data.prefs) ? W('同一台騎到底，快滿 30 分鐘時在站旁換一台', 'Keep riding; swap at a dock near 30 minutes') : W('同一台騎到最後才還，停留時也在計費', 'Keep one bike to the end; stops are charged too')}</div>` : !mini && later ? returnsAt(all) : ''}
        ${!mini && (p.miss || p.off || p.late || lateShown(p, p.arr) || p.note || p.rivers?.length) ? `<div class="ot-plan-sub${p.miss || p.off || p.late || lateShown(p, p.arr) ? ' warn' : ' note'}">${e(p.off || p.miss || p.late || (lateShown(p, p.arr) ? W(`比 ${hm(p.deadline)} 晚 ${lateShown(p, p.arr)} 分到`, `${lateShown(p, p.arr)} min after ${hm(p.deadline)}`) : '') || p.note || W(`${p.riverBy || '騎車'}過${p.rivers.join('、')}（汽車橋）`, `${tagText(p.riverBy || '騎車')} across ${p.rivers.join(', ')} (road bridge)`))}</div>` : ''}
      </button>
      ${on ? `${deps(lead, i)}${stepsHtml(p, c)}</div>` : ''}`;
  };
  // The routes' cards: the recommendations in full, then the other good ways a row each under them, best
  // first (feedback: all the good ways, never the bad ones; a way set aside shows only when pinned).
  // (A way whose first bus is gone before you're at its stop isn't listed, unless that's every way.)
  const fine = c.plans.some(p => p.lead !== false && !p.gone);
  const leads = c.plans.map((p, i) => [p, i]).filter(([p]) => p.lead !== false && (!p.weak || picked(c, p)) && (!p.gone || !fine || picked(c, p)));
  const card_ = ([p, i], compact = false) => row(c.plans[shownAt(i)], shownAt(i), i, compact);
  // (Your pinned ways first, then the recommendations best first: as 交通's card has them.)
  const tops = leads.filter(([p]) => p.top || picked(c, p)).sort(([a], [b]) => picked(c, b) - picked(c, a) || (a.score ?? 0) - (b.score ?? 0) || a.arr - b.arr);
  const rest = goodRest(tops.map(([p]) => p), leads.filter(([p]) => !p.top && !picked(c, p))).sort(([a], [b]) => (a.score ?? 0) - (b.score ?? 0) || a.arr - b.arr);
  const order = c.routeOrder || 'recommended';
  const visible = [...tops, ...rest].map(([, i]) => c.plans[shownAt(i)]);
  const compare = visible.length > 1 && !c.then?.length && !open;
  const sharedNow = when.by === 'now' && visible.length > 1 && visible.every(p => Math.abs(p.dep - Date.now()) < 60000);
  const modes = [
    ['recommended', W('推薦', 'Recommended')],
    ['arrival', W('最早到', 'Earliest arrival')],
    ['walk', W('少走路', 'Least walking')]
  ];
  const controls = compare ? `<div class="ot-compare-head">
    <h3>${W('比較路線', 'Compare routes')}</h3>
    <div class="ot-compare-options" role="group" aria-label="${W('排序方式', 'Sort routes')}">${modes.map(([key, text]) =>
      `<button class="q-chip" type="button" data-route-order="${key}" aria-pressed="${order === key}">${text}</button>`).join('')}</div>
  </div>` : '';
  if (compare && order !== 'recommended') {
    const sorted = [...tops, ...rest].sort(([, i], [, j]) => {
      const a = c.plans[shownAt(i)];
      const b = c.plans[shownAt(j)];
      return Number(picked(c, b)) - Number(picked(c, a)) ||
        (order === 'walk' ? (a.walk || 0) - (b.walk || 0) : 0) || a.arr - b.arr;
    });
    return `${top}${controls}<div class="ot-plans ot-compare-plans">${sorted.map(x => card_(x)).join('')}</div>`;
  }
  return `${top}${controls}<div class="ot-plans${compare ? ' ot-compare-plans' : ''}">${tops.map(x => card_(x)).join('')}</div>
    ${rest.length ? `<h3 class="ot-plans-more">${W(`其他 ${rest.length} 種走法`, `${rest.length} other ways`)}</h3><div class="ot-plans ot-plans-rest${compare ? ' ot-compare-plans' : ''}">${rest.map(x => card_(x, !compare)).join('')}</div>` : ''}`;
}
// The ways under the recommendations worth a row: none another way beats (leaves no sooner, there no
// later, no more changes), none half as long again as the quickest of the recommendations (and 20
// minutes more), none setting out another day while a way goes today.
export function goodRest(tops, rest) {
  const all = [...tops, ...rest.map(([p]) => p)];
  const dur = p => p.arr - p.dep;
  // (Each against the ways with no more riding on a YouBike than it: a bus
  // and 7 minutes is an option beside riding 20, or the train and riding 15,
  // however much sooner they are; feedback, 青嵐站 → 示範公園, 晨光7號.)
  const rode = p => p.legs.reduce((a, l) => a + (l.mode === 'bike' ? l.dur || 0 : 0), 0);
  const asMuch = (q, p) => rode(q) <= rode(p) + 3 * 60;
  const quick = p => Math.min(...(tops.length ? tops : all).filter(q => asMuch(q, p)).map(dur));
  const day = p => tw(p.dep).date;
  const today = tw(Math.min(...all.map(p => p.dep))).date;
  const beaten = p => all.some(q => q !== p && asMuch(q, p) && q.dep >= p.dep && q.arr <= p.arr && (q.transfers || 0) <= (p.transfers || 0) && (q.dep > p.dep || q.arr < p.arr || (q.transfers || 0) < (p.transfers || 0)));
  return rest.filter(([p]) => !beaten(p) && dur(p) <= Math.max(quick(p) * 1.5, quick(p) + 20 * 60_000) && (day(p) === today || !all.some(q => day(q) === today)));
}
// A stretch of a trip with stops, short: its rides (YouBike too), or a walk of all its minutes.
// With stops, a way that isn't one kept bike: where its YouBike goes back (a
// stretch riding into a stop), and whether another is rented on, said as the
// kept way's line is, so the two read apart (feedback).
function returnsAt(all) {
  const rides = q => q.legs.some(l => l.mode === 'bike');
  const at = all.slice(0, -1).map((q, k) => (rides(q) ? k + 1 : 0)).filter(Boolean);
  if (!at.length) return '';
  const again = at.some(k => rides(all[k]));
  const n = at.join('、');
  return `<div class="ot-plan-sub">${W(`到第 ${n} 站先還車${again ? '，離開時再借一台' : ''}`, `Return the bike at stop ${at.join(', ')}${again ? '; rent another to go on' : ''}`)}</div>`;
}
function stretchChips(q) {
  const rides = q.legs.filter(l => l.mode !== 'walk');
  return legChips(rides.length ? rides : [{ mode: 'walk', dur: (q.arr - q.dep) / 1000 }]);
}
// On board (the plans are from the train navigation has you on; the start field
// says which, 自強 123 上): 不在車上 to plan from the street.
function aboardHtml(c) {
  if (!c.aboard) return '';
  return `<div class="ot-aboard q-chips" role="group" aria-label="${W('你在車上', 'On board')}"><button class="q-chip" type="button" data-card="not-aboard">${W('不在車上', 'Not on it')}</button></div>`;
}
const trainShort = r => (r.mode === 'hsr' ? W(`高鐵 ${r.train.no} 次`, `HSR ${r.train.no}`) : `${trainKind(r.train.type)} ${r.train.no}`);

// When to leave: 「12 分後出發」 soon, else 「建議 06:05 出發」; and when you're there.
function leaveText(p) {
  if (p.aboard) return W('在車上', 'On board');
  const m = Math.round((p.dep - Date.now()) / 60_000);
  return m <= 0 ? W('現在出發', 'Leave now') : m < 60 ? W(`${m} 分後出發`, `Leave in ${m} min`) : W(`建議 ${hm(p.dep)} 出發`, `Leave ${hm(p.dep)}`);
}

// Which planner didn't answer, said plainly: only when no plan came at all
// (when there are plans, they're what matters).
// Some of the planning didn't answer: said once, plainly, never which source (RULEBOOK §2: no source names on screen).
function sourcesNote(src) {
  const bad = Object.entries(src || {}).some(([k, v]) => ['google', 'tdx', 'tdxBike'].includes(k) && !['ok', 'off', 'cap', 'nokey'].includes(v));
  return bad ? `<p class="ot-note">${W('有些路線暫時查不到，稍後再試一次。', 'Some routes couldn’t be found just now; try again shortly.')}</p>` : '';
}

// The saved trip a plans card is (the same two ends), and the plans pinned on it.
function tripOf(c) {
  const near = (a, b) => a && b && a.lat != null && b.lat != null && meters(a.lat, a.lon, b.lat, b.lon) < 80;
  return ctx.data.saved.find(x => (near(x.to, c.to) && (c.fromHere ? !x.from : near(x.from, c.from))) || (x.from && near(x.from, c.to) && (c.fromHere ? !x.to : near(x.to, c.from)))) || null;
}
const picked = (c, p) => Boolean(tripOf(c)?.picks.includes(pickSig(p)));
// ☆ on one plan: that way pinned on the trip, shown first in 交通. No trip
// yet: a one-time trip of its own, that day and leaving then, so 交通 shows
// this very way (this bike, this train) and lets it go after the day (feedback:
// "pin a specific plan … like a one time thing"); pinned on a
// saved trip, every day's.
export const oneTimeTrip = (c, p) => ({ name: c.to.name, from: c.fromHere ? null : { name: c.from.name, lat: c.from.lat, lon: c.from.lon }, to: { name: c.to.name, lat: c.to.lat, lon: c.to.lon }, date: tw(p.dep).date, time: tw(p.dep).hm, by: 'depart', picks: [] });
function togglePick(c, p) {
  if (!p) return;
  const k = pickSig(p);
  let t = tripOf(c);
  const fresh = !t;
  if (!t) {
    if (ctx.data.saved.length >= MAX_SAVED) return ctx.status(W(`最多 ${MAX_SAVED} 個行程`, `Up to ${MAX_SAVED} trips`));
    t = cleanSaved(oneTimeTrip(c, p));
    if (!t) return;
    ctx.data.saved = [...ctx.data.saved, t];
  }
  const on = t.picks.includes(k);
  const next = cleanSaved({ ...t, picks: on ? t.picks.filter(x => x !== k) : [k, ...t.picks] });
  ctx.data.saved = ctx.data.saved.map(x => (x.id === t.id ? next : x));
  ctx.save();
  ctx.status(on ? W('已取消釘選這個方案', 'Unpinned this route') : fresh ? W(`已釘選：「交通」會列出 ${hm(p.dep)} 這一趟`, `Pinned: Transit shows this ${hm(p.dep)} trip`) : W('已釘選這個方案：「交通」會先列出它的下一班', 'Pinned: Transit lists its next ride first'));
  if (card) renderCard();
  ctx.refreshTabs?.();
}


// A YouBike step's two ends, a row each: 借 or 還, the station's whole
// name, and under it what's there now as small tags (the bikes, the
// 電輔車, the free docks; one line of all of it wrapped or was cut).
const bikeEnd = (k, name, tags) =>
  `<span class="ot-bike-end"><i class="ot-bike-k">${k}</i><span class="ot-bike-at"><span class="ot-bike-name q-fit-wrap">${e(shown(name))}</span>${tags.length ? `<span class="ot-bike-tags">${tags.map(([a, n]) => `<span class="ot-bike-tag${Number(n) ? '' : ' none'}">${a}<b>${e(String(n))}</b></span>`).join('')}</span>` : ''}</span></span>`;
function stepsHtml(p, c = card) {
  // With stops: each stretch's steps, 抵達 each stop between them.
  const later = restOf(c, p) || [];
  const stopAt = (q, k) => `<li class="stop"><span class="ot-step-time">${e(hm(q.arr))}</span><span class="ot-step-i">${k + 1}</span><span class="ot-step-what"><b>${W('抵達', 'Arrive')} ${e(shown([c.to, ...c.then][k]?.name || ''))}</b></span></li>`;
  // (Each step its place in the whole way, as drawPlan draws it: a tap frames it.)
  const at = [p, ...later].map((q, k, all) => all.slice(0, k).reduce((a, x) => a + x.legs.length, 0));
  const acts = `<span class="ot-plan-acts">${canNav(p) ? `<button type="button" class="q-btn primary" data-card="nav">${icon('route')} ${W('開始導航', 'Start')}</button>` : `<span class="ot-nav-later">${W(`${e(hm(p.dep - NAV_LEAD))} 起可以開始導航`, `Directions from ${e(hm(p.dep - NAV_LEAD))}`)}</span>`}${p.aboard ? '' : `<button type="button" class="q-btn tint${picked(c, p) ? ' on' : ''}" data-card="pick">${icon('star')} ${picked(c, p) ? W('已釘選', 'Pinned') : W('釘選方案', 'Pin route')}</button>`}</span>`;
  return `${acts}<ol class="ot-steps">${[p, ...later].map((q, k) => `${k ? stopAt([p, ...later][k - 1], k - 1) : ''}${stepItems(q.legs, at[k])}`).join('')}<li class="end" data-leg="end"><span class="ot-step-time">${e(hm((later.at(-1) || p).arr))}</span><span class="ot-step-i">${icon('pin')}</span><span class="ot-step-what"><b>${W('抵達', 'Arrive')}${c.then?.length ? ` ${e(shown([c.to, ...c.then][later.length].name || ''))}` : ''}</b></span></li></ol>`;
}
function stepItems(legs, from = 0) {
  return legs
    .map((l, k) => {
      const c = legColor(l);
      // (The ride you're on: from now, not from the station it left.)
      const t0 = l.aboard ? l.aboard.at : l.dep;
      const long = e(minsText(l.aboard ? (l.arr - t0) / 1000 : l.dur));
      const small = (...xs) => `<small>${xs.filter(Boolean).join('・')}</small>`;
      const maps = `<span class="ot-step-gm" role="link" data-maps="${e(mapsLink(l.to, 'bicycling', l.from))}">${icon('route')}${mapsName()}</span>`;
      // Each: what to do, then how far and how long, then its places.
      const what =
        l.mode === 'walk'
          ? `<b>${W('步行', 'Walk')} ${e(distText(l.dist))}</b>${small(l.to?.name ? W(`到 ${e(shown(l.to.name))}`, `To ${e(shown(l.to.name))}`) : '', long)}`
          : l.mode === 'bike'
            ? `<b>${l.swap ? W('換一台，騎', 'Swap, ride') : W('騎', 'Ride')} ${l.ebike ? W('YouBike 電輔車', 'YouBike e-bike') : 'YouBike'}</b>${small(e(distText(l.dist)), long)}${bikeEnd(l.kept ? W('騎', 'On') : W('借', 'Rent'), l.from.name, l.rent ? (l.ebike ? [[`${icon('bolt')}${W('電輔', 'e')}`, l.rent.ebike]] : [[`${icon('bike')}${W('一般', 'bikes')}`, l.rent.bikes], [`${icon('bolt')}${W('電輔', 'e')}`, l.rent.ebike || 0]]) : [])}${bikeEnd(l.park ? W('停', 'Park') : W('還', 'Return'), l.to.name, l.ret ? [[W('空位', 'docks'), l.ret.ret]] : [])}${l.to?.lat != null ? maps : ''}`
            : `<b>${e(MODE_NAME[l.mode])} ${e(l.mode === 'tra' ? trainKind(l.short || l.name) : l.short || l.name)}</b>${small(e(wayText(l) || ''), l.stops ? W(`${l.stops} 站`, `${l.stops} stops`) : '', long)}<small class="ot-step-line q-fit-wrap" title="${e(l.agency || '')}">${l.aboard ? W('在車上', 'On board') : e(shown(l.from.name))} → ${e(shown(l.to.name))}</small><span class="ot-live" data-live="${e(`${l.mode}|${l.short || l.name}|${l.from.lat}|${l.from.lon}`)}"></span>${rideBookHtml(l)}`;
      return `<li class="${l.mode === 'walk' ? 'walk' : 'ride'}" style="--c:${e(c)}" data-leg="${from + k}"><span class="ot-step-time">${e(hm(t0))}${l.live ? `<i class="ot-livedot" title="${W('即時', 'Live')}"></i>` : ''}</span>${l.mode === 'bike' ? '<span class="ot-step-i ot-logo"><img src="./img/youbike.png" alt="" width="28" height="28" decoding="async"></span>' : `<span class="ot-step-i">${icon(l.mode)}</span>`}<span class="ot-step-what">${what}</span></li>`;
    })
    .join('');
}

function selectPlan(i) {
  if (!card?.plans?.[i]) return;
  card.sel = card.sel === i ? -1 : i;
  // A trip opened sits at half: its steps below, its route on the map above (feedback: at
  // the lowest stop it showed nothing, pulled up it hid the map). Closed, the list goes back where it was.
  if (card.sel >= 0) {
    if (listDetent == null) listDetent = msheet.detent;
    if (msheet.detent !== half()) msheet.set(half());
  } else if (listDetent != null) {
    if (msheet.detent === half() && listDetent !== 'peek') msheet.set(listDetent);
    listDetent = null;
  }
  renderCard();
  // (The time picked in view in its row of the day's times.)
  const pill = $('card').querySelector('.ot-plan.on .ot-dep.on');
  if (pill) pill.parentElement.scrollLeft = Math.max(0, pill.offsetLeft - 60);
  drawPlan(card.plans[card.sel >= 0 ? card.sel : 0], { fit: card.sel >= 0 });
  // The buses' next times, and the roads its walks and rides take, for the plan opened.
  if (card.sel >= 0) {
    liveLegs(card.plans[card.sel]);
    roadLegs(card.plans[card.sel]);
  }
}
// The streets a plan's walks and YouBike rides go along (planners give
// walks a line; our own legs are straight until this), then drawn again.
// (`roads: 'bike'`: the buses' stops and the rides' streets (OpenStreetMap's free bike router), for the
// plan drawn before any is opened; the walks' streets (Google's, billed) wait for a plan opened.)
async function roadLegs(p, { lit = -1, roads = true } = {}) {
  // (A trip with stops: its stretches after each stop too, never left straight
  // past the first stop; feedback, 外縣市 → 示範麵店 → 示範公園: "after that
  // destination it's all straight line".)
  const legs = tripLegs(p);
  legs.forEach(knownRoad);
  const todo = !roads ? [] : legs.filter(l => (l.mode === 'bike' || (l.mode === 'walk' && !l.poly)) && !l.road && l.from?.lat != null && l.to?.lat != null && (l.dist || 0) > 120);
  // A ride the planner gave no shape: along its line (shapes.mjs: a bus its
  // route's road, a train or the metro its track), else a bus through its
  // stops; never a straight line across town.
  const buses = legs.filter(l => l.mode === 'bus' && noLine(l) && l.from?.lat != null && l.to?.lat != null);
  // (A train with a planner's shape too: checked against its own stops once, below.)
  // (A train's way drawn before the track was whole, straight between far stops, drawn again: TRACK_V.)
  const rails = legs.filter(l => (l.mode === 'tra' || l.mode === 'hsr' || l.mode === 'metro') && (l.mode !== 'metro' ? l.track !== TRACK_V : noLine(l)) && l.from?.lat != null && l.to?.lat != null);
  if (!todo.length && !buses.length && !rails.length) return;
  await Promise.all([
    ...buses.map(async l => {
      const o = l.route?.uid ? l : await officialLeg(l).catch(() => l);
      const road = await busWay(l, o.route).catch(() => null);
      const path = road || (await busPath(l).catch(() => null));
      if (path?.length > 1) Object.assign(l, { path, thru: !road });
    }),
    ...rails.map(async l => {
      // A train that stops between: by its own stops, a hop at a time (the
      // shortest way along the track took a 普悠瑪 月港 → 彰化 by the 海線; it
      // runs the 山線 by 台中, feedback). Else, or a train the stops
      // can't place, the shortest way along its line.
      const stops = l.mode === 'metro' ? null : await trainStops(l).catch(() => null);
      if (l.mode !== 'metro') l.track = TRACK_V;
      // (A planner's shape that passes a stop of the train's by more than 1.5 km is the wrong line: by the stops.)
      if (l.poly) {
        const pts = legPath(l);
        const off = (stops || []).slice(1, -1).some(([a, b]) => !pts.some(([x, y]) => meters(a, b, x, y) < 1500));
        if (!off) return;
      }
      let path = stops?.length > 2 ? await railWayByStops(l.mode, stops).catch(() => null) : null;
      path ||= await railWay(l).catch(() => null);
      if (!path && stops) path = await railWayByStops(l.mode, stops).catch(() => null);
      if (path?.length > 1) {
        l.path = path;
        delete l.thru;
        delete l.poly;
      }
    }),
    ...todo.map(async l => {
      // A walk: the one walk (walkTo, Google's streets), from where you are
      // as the strip and the cards have it when it starts beside you; a
      // ride: OpenStreetMap's bike router. (Before a plan's opened: OpenStreetMap's foot router, free.)
      const here = l.mode === 'walk' && ctx.here && meters(ctx.here.lat, ctx.here.lon, l.from.lat, l.from.lon) < 50;
      const r = l.mode === 'walk' && roads !== 'bike' ? await (here ? walkFrom(ctx.here, l.to, { line: true }) : walkTo(l.from, l.to, { line: true }).catch(() => null)) : await roadPath(l.mode, l.from, l.to);
      if (!r?.poly) return;
      l.road = true;
      l.poly = r.poly;
      l.fmt = '';
      // (Its length too: the streets' walking distance, not the straight line's guess.)
      l.dist = r.dist;
      roadsKnown.set(roadKey(l), { poly: r.poly, dist: r.dist });
    })
  ]);
  for (const q of [p, ...stretchesAfter(p)]) q.walk = q.legs.filter(l => l.mode === 'walk').reduce((a, l) => a + (l.dist || 0), 0);
  if (card?.plans?.includes(p) && (card.plans[card.sel] === p || (card.sel < 0 && card.plans[0] === p) || navFull())) {
    // (Navigating: the trip as navigation draws it, the step you're at lit, never the plan's own look over it.)
    const n = navFull() ? navNow() : null;
    if (n) drawPlan(n.plan, { fit: false, lit: n.i });
    else drawPlan(p, { fit: false, lit });
    if (!navFull()) renderCard();
  } else if (card?.plans?.length && !card.plans.includes(p) && !navFull()) {
    // The plans came again while these streets were asked (the buses' times): the one shown now, its streets
    // (the same answers, kept), never left straight.
    roadLegs(card.plans[card.sel >= 0 ? card.sel : 0], { roads: card.sel >= 0 ? true : 'bike' });
  }
}
// The roads found for a walk or a ride, by its ends: a stretch after a stop
// is a fresh copy each time it's timed on (chainOn), and keeps its road.
const roadsKnown = new Map();
const roadKey = l => `${l.mode}:${l.from.lat.toFixed(5)},${l.from.lon.toFixed(5)}>${l.to.lat.toFixed(5)},${l.to.lon.toFixed(5)}`;
function knownRoad(l) {
  if ((l.mode !== 'walk' && l.mode !== 'bike') || l.road || (l.mode === 'walk' && l.poly) || l.from?.lat == null || l.to?.lat == null) return;
  const r = roadsKnown.get(roadKey(l));
  if (r) Object.assign(l, { road: true, poly: r.poly, fmt: '', dist: r.dist });
}
// A way's stretches after its stops: navigating, those it carries; on the
// plans card, those planned on from it (restOf).
const stretchesAfter = p => (p.later?.length ? p.later : card?.plans?.includes(p) ? restOf(card, p) || [] : []);
// Every leg of the trip, to its last place.
const tripLegs = p => [p, ...stretchesAfter(p)].flatMap(q => q.legs);
// A ride with no line of its own yet: none at all, or only its stops joined
// (`thru`: navigation's own first look at it, nav.mjs; kept as if it were its
// road, the bus was drawn straight over the houses the whole trip, 12-29).
const noLine = l => !l.poly && (!l.path || l.thru);
// A leg drawn as a straight line that has a road or a line to follow (roadLegs would find it).
// (Asked once a minute while navigating, and at once for a new end: a walk no
// router can draw isn't asked again at every step.)
const roadTried = new WeakMap();
const triedNow = l => roadTried.get(l)?.to === l.to && Date.now() - roadTried.get(l).at < 60_000;
const needsRoad = l => !triedNow(l) && l.from?.lat != null && l.to?.lat != null && ((l.mode === 'bike' || (l.mode === 'walk' && !l.poly)) ? !l.road && (l.dist || 0) > 120 : l.mode === 'bus' || l.mode === 'metro' ? noLine(l) : (l.mode === 'tra' || l.mode === 'hsr') && l.track !== TRACK_V);
// A leg's way on the map: its shape; no shape from the planner, through its
// own stops when navigation has them (nav.mjs), else a straight line. → [[lat, lon]…]
function legPath(l) {
  const polys = Array.isArray(l.poly) ? l.poly : l.poly ? [l.poly] : [];
  const path = polys.flatMap(x => decodeLine(x, l.fmt));
  if (path.length) return l.mode === 'walk' || l.mode === 'bike' ? trimEnds(path, l.from, l.to) : path;
  if (Array.isArray(l.path) && l.path.length > 1) return l.path;
  return l.from?.lat && l.to?.lat ? [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]] : [];
}
// A walk's or a ride's line without its detour past either end: a road path
// taken to the road point nearest a YouBike station inside a block went on
// past the station and back, so the walk to it and the ride from it ran over
// each other there (feedback, 楓林: "these lines are broke"). From
// each end the line is cut where it stops coming nearer the place it ends
// at (or starts from), and joined to the place itself.
export function trimEnds(path, from, to) {
  if (path.length < 3) return path;
  const d = (k, p) => meters(path[k][0], path[k][1], p.lat, p.lon);
  let a = 0;
  let b = path.length - 1;
  if (to?.lat != null) while (b > 1 && d(b - 1, to) < d(b, to) - 2) b--;
  if (from?.lat != null) while (a < b - 1 && d(a + 1, from) < d(a, from) - 2) a++;
  if (a === 0 && b === path.length - 1) return path;
  const out = path.slice(a, b + 1);
  if (a > 0) out.unshift([from.lat, from.lon]);
  if (b < path.length - 1) out.push([to.lat, to.lon]);
  return out;
}
// A trip's YouBike stations, where you take a bike and where it goes back:
// each as the map's own station marker, its tip on the station (looking at
// the trip and navigating, when the map's other bike stations are off),
// with what you need there: where you take one its bikes (and ⚡), where it
// goes back its docks (a parking P), a swap (every 30 minutes, returned and
// another taken at one station) both, once.
//   → [{ st, rent, ret }]
export function planBikes(legs) {
  const at = new Map();
  for (const l of legs.filter(l => l.mode === 'bike'))
    for (const [st, role] of [[l.rent, 'rent'], [l.ret, 'ret']])
      if (st?.uid && st.lat != null) at.set(st.uid, { st, rent: false, ret: false, ...at.get(st.uid), [role]: true });
  return [...at.values()];
}
const dockLevel = s => (s.ok === false ? 'off' : s.ret === 0 ? 'none' : s.ret <= 3 ? 'few' : 'ok');
const LEVELS = ['ok', 'few', 'none', 'off'];
// (The station now when the city's bikes are in: `live`.)
// (Bare: its bike alone, no counts: on a ride, in the map's own view.)
export function planBikeMarker({ st, rent, ret }, live = null, bare = false) {
  const s = live || st;
  const lv = [rent && bikeLevel(s), ret && dockLevel(s)].filter(Boolean).sort((a, b) => LEVELS.indexOf(b) - LEVELS.indexOf(a))[0];
  // (Docks as a parking sign's P, bikes as the map's own: its bike, the count, ⚡.)
  const parts = s.ok === false ? [`${icon('bike')}<b>${W('停', '–')}</b>`] : [ret && `${icon('dock')}<b>${s.ret}</b>`, rent && `${icon('bike')}<b>${s.bikes}</b>${s.ebike ? `<i>${icon('bolt')}${s.ebike}</i>` : ''}`].filter(Boolean);
  if (bare) return { id: `pbike:${st.uid}`, lat: st.lat, lon: st.lon, cls: `bike plan bare ${lv}`, z: 20, kind: 'bike', data: s, html: icon('bike') };
  return { id: `pbike:${st.uid}`, lat: st.lat, lon: st.lon, cls: `bike plan ${lv}`, z: 20, kind: 'bike', data: s, html: parts.join('<s></s>') };
}
// A ride's end without its station (a plan from elsewhere): a bike at the spot.
export const bikeReturns = legs =>
  legs.filter((l, k) => {
    const next = legs[k + 1];
    return l.mode === 'bike' && l.to?.lat != null && !(next?.mode === 'bike' && next.from?.lat != null && meters(l.to.lat, l.to.lon, next.from.lat, next.from.lon) < 40);
  });
// The navigation map, one standard (feedback: "make it some standard").
// Every draw (start, opened again, back from small, 換一條路, a new fix, 我的位置,
// a finger on the map and 10 s after it) reads it from where things are now,
// never from what was drawn before.
//
//   step              framed (the map's own view)          marks
//   walk / YouBike    you to where this step ends            start, end, boarding marks ahead,
//                                                            your YouBike stations with bikes/docks
//   at the stop       the stop and you                       the same
//   on a bus/train    you to your stop, every stop between   the ride's stops (yours named), where
//                                                            you got on, the end; your YouBike
//                                                            stations as a bare bike, no counts
//   the stop before   you, your stop, the walk after it      the same, ring alert (nav.mjs ringNow)
//   yours             (close: find your YouBike)
//   a finger moved    where you put it; back to the view     on a ride, zoomed in (16+): counts
//   the map           10 s after                             shown; zoomed out: bare again
//
// Never: other YouBike stations, a station's counts on a ride in the map's own view.
// (Framing: nav.mjs stageView. Bare or counted is checked again whenever the map stops moving.)
const COUNT_ZOOM = 16;
function navLook(p, lit) {
  const nv = lit >= 0 ? navNow() : null;
  const riding = Boolean(nv?.aboard);
  const bare = riding && (navFollow || (map?.zoom?.() ?? 0) < COUNT_ZOOM);
  return {
    riding,
    bare,
    // Your own YouBike stations: on a ride, every one after it, to the trip's last place
    // (feedback, on a 自強: those after the next train and after the stop had gone); else all.
    bikeLegs: riding ? p.legs.slice(lit + 1) : p.legs,
    // Where each ride (and a YouBike of your own) starts: on a ride, only where you got on.
    boards: riding ? [p.legs[lit]] : p.legs.filter((l, k) => k >= Math.max(0, lit))
  };
}
let lookBare = null;
let planDraw = 0;

// A trip's marks never on top of each other (feedback: "packed together can't see
// nothing"): at the map's zoom, the more important mark wins its spot (the end, the start,
// where you board, your YouBike stations), one that would cover it is left out until you
// zoom in, and your stop's name is dropped (its dot stays) where it would run over another.
// The ride's small stop dots are always drawn. (Boxes in CSS pixels round each mark's point.)
const markBox = it => {
  const c = ` ${it.cls} `;
  if (c.includes(' dest ')) return [-22, -40, 22, 12];
  if (c.includes(' from ')) return [-10, -10, 10, 10];
  if (c.includes(' board ')) return [-15, -15, 15, 15];
  if (c.includes(' bike ')) return c.includes(' bare ') ? [-17, -17, 17, 17] : [-18, -32, 62, 14];
  return null;
};
const MARK_RANK = it => (/\bdest\b/.test(it.cls) ? 0 : /\bfrom\b/.test(it.cls) ? 1 : /\bboard\b/.test(it.cls) ? 2 : 3);
const worldPx = (lat, lon, z) => {
  const n = 256 * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
export function declutter(list, z) {
  if (!Number.isFinite(z)) return list;
  const taken = [];
  const at = (it, box) => {
    const [x, y] = worldPx(it.lat, it.lon, z);
    return [x + box[0], y + box[1], x + box[2], y + box[3]];
  };
  const out = new Map();
  for (const it of list.filter(markBox).sort((a, b) => MARK_RANK(a) - MARK_RANK(b))) {
    const r = at(it, markBox(it));
    if (taken.some(t => hits(t, r))) out.set(it.id, { ...it, cls: `${it.cls} tuck` });
    else taken.push(r);
  }
  for (const it of list) {
    if (!/\boff\b/.test(it.cls) || !it.name) continue;
    const r = at(it, [10, -12, 26 + [...it.name].length * 13, 12]);
    if (taken.some(t => hits(t, r))) out.set(it.id, { ...it, cls: `${it.cls} nolabel` });
    else taken.push(r);
  }
  return list.map(it => out.get(it.id) || it);
}
let planMarks = [];
let planZoom = null;
function setPlanMarks(list) {
  planMarks = list;
  planZoom = map?.zoom?.() ?? null;
  map.layer('plan').set(declutter(list, planZoom));
}
function drawPlan(p, { fit = true, lit = -1 } = {}) {
  if (!p) return map.lines('plan', []);
  // A way on a card with stops: the whole trip, to its last place.
  // (Navigating one: its stretches after each stop, drawn after it.)
  const later = lit < 0 && card?.plans?.includes(p) ? restOf(card, p) : lit >= 0 ? p.later : null;
  // (Each stop on the way marked too, as the end is: feedback, 示範麵店 had no mark.)
  const stops = later?.length ? (lit >= 0 ? [p.dest, ...(p.then || [])] : [card.to, ...(card.then || [])]).slice(0, later.length).filter(x => x?.lat != null) : [];
  if (later?.length) p = { ...p, legs: [...p.legs, ...later.flatMap(q => q.legs)], dest: lit >= 0 ? p.then?.[later.length - 1] || p.dest : card.then?.[later.length - 1] || p.dest };
  // (Its own YouBike stations, only: drawLayers.)
  if (!navFull()) drawLayers();
  const lines = [];
  const pts = [];
  // Each stretch drawn from where the one before it ends and on to its own stop: a ride's road starts on the
  // street, a few metres from the dock and the walk to it, and the lines stood apart (feedback: 楓林, "the
  // line should connect"). (Joined only across a gap of a few metres to 60: a real gap is a real walk.)
  let prev = null;
  for (const [k, l] of p.legs.entries()) {
    knownRoad(l);
    const path = joinedPath(legPath(l), l, prev);
    if (!path.length) continue;
    prev = path.at(-1);
    // Navigating: the whole trip in its colours, the step you're on the boldest, the steps behind you faint.
    const done = lit >= 0 && k < lit;
    const on = lit < 0 || k === lit;
    lines.push({ pts: path, color: done ? '#4b5263' : l.mode === 'walk' ? '#c5ccd8' : legColor(l), width: l.mode === 'walk' ? 4 : on ? 8 : 6, dash: l.mode === 'walk' || (l.mode === 'bike' && !l.road && !l.poly && !l.path), z: on ? 6 : done ? 3 : 5 });
    pts.push(...path.map(([lat, lon]) => ({ lat, lon })));
  }
  map.lines('plan', lines);
  // Where it starts (the plan's own, not the card's: navigating, another may be open) and where it ends: a pin, like Maps'.
  const start = p.legs[0]?.from;
  const end = p.dest?.lat != null ? p.dest : p.legs.at(-1)?.to;
  // The place's own dropped pin already marks where it ends: one mark there, not two on top of each other.
  const marked = selDrop && end?.lat != null && meters(selDrop.lat, selDrop.lon, end.lat, end.lon) < 60;
  const look = navLook(p, lit);
  const { bare } = look;
  const ahead = look.bikeLegs;
  const bikes = planBikes(ahead);
  const marks = live => [
    ...(start?.lat != null ? [{ id: 'from', lat: start.lat, lon: start.lon, cls: 'end from', z: 30, html: '<i></i>' }] : []),
    ...(end?.lat != null && !marked ? [{ id: 'to', lat: end.lat, lon: end.lon, cls: 'dest', z: 32, html: `<i aria-label="${e(end.name || W('目的地', 'Destination'))}">${icon('pin')}</i>` }] : []),
    ...stops.map((x, k) => ({ id: `stop${k}`, lat: x.lat, lon: x.lon, cls: 'dest stop', z: 31, html: `<i aria-label="${e(x.name || W('停留點', 'Stop'))}">${icon('pin')}</i>` })),
    // (On a ride: where you got on stays marked, the line never left dangling.)
    ...look.boards.filter(l => l.mode !== 'walk' && l.from?.lat && !(l.mode === 'bike' && (l.rent?.uid || l.kept))).map((l, k) => ({ id: `b${k}`, lat: l.from.lat, lon: l.from.lon, cls: 'board', z: 20, html: `<i style="--c:${e(legColor(l))}">${icon(l.mode)}</i>` })),
    ...bikes.map(b => planBikeMarker(b, live?.get(b.st.uid), bare)),
    ...bikeReturns(ahead).filter(l => !l.ret?.uid && !l.park).map((l, k) => ({ id: `r${k}`, lat: l.to.lat, lon: l.to.lon, cls: 'board', z: 20, html: `<i style="--c:${e(legColor(l))}">${icon('bike')}</i>` })),
    // Navigating: each ride's stops on its line (a bus's, a train's, the metro's), where you get off ringed.
    // (On board: from the stop you're coming to, that one marked next.)
    // (Each stop a ringed dot; behind you dimmed, the next one bigger, yours ringed and named.)
    ...(lit >= 0 ? navStops() : []).flatMap(({ k, stops, cur, next }) =>
      stops.slice(1).map((s, x, all) => {
        const at = x + 1;
        const off = x === all.length - 1;
        const cls = off ? ' off' : cur && at < next ? ' past' : cur && at === next ? ' next' : '';
        return { id: `s${k}:${x}`, lat: s.lat, lon: s.lon, cls: `stopdot${cls}`, z: off ? 18 : 15, name: off ? shown(s.name || '') : '', html: `<i style="--c:${e(legColor(p.legs[k]))}" title="${e(s.name || '')}"></i>${off && s.name ? `<b style="--c:${e(legColor(p.legs[k]))};color:${e(inkOn(legColor(p.legs[k])))}">${e(shown(s.name))}</b>` : ''}` };
      })
    )
  ];
  const run = ++planDraw;
  lookBare = lit >= 0 ? bare : null;
  setPlanMarks(marks(null));
  // Its YouBike stations as they are now (bikes to take, docks to return to).
  if (bikes.length)
    ctx
      .cityOf(bikes[0].st.lat, bikes[0].st.lon)
      .then(city => city && cityBikes(city))
      .then(list => list && run === planDraw && setPlanMarks(marks(new Map(list.map(x => [x.uid, x])))))
      .catch(() => {});
  if (fit && pts.length) map.fit(pts, fitPad(30, 0.5));
}

// A bus leg's live line, short enough for one row: the bus you'd catch
// (the first at the stop once you're there, `ready`), live or as planned.
// One that's on its way now and gone before you're there is "趕不上" only
// when it's the plan's own bus; a later bus chosen (its time picked from
// the chips) hasn't set off yet, so it isn't among the live ones: its
// timetable time, not the earlier bus's "趕不上" (2026-10-10).
export function liveLegText(l, times, off, ready, now = Date.now()) {
  const mins = at => Math.max(0, Math.round((at - now) / 60_000));
  const bus = times.find(t => t.at >= ready - 60_000 && t.at <= l.dep + 25 * 60_000);
  if (bus) {
    const late = Math.round((bus.at - l.dep) / 60_000);
    return W(`${bus.planned ? '預計' : '即時'} ${hm(bus.at)} 到站 · ${mins(bus.at)} 分後${late > 3 ? ` · 晚 ${late} 分` : ''}`, `${bus.planned ? 'Planned' : 'Live'}: due ${hm(bus.at)} · in ${mins(bus.at)} min${late > 3 ? ` · ${late} min late` : ''}`);
  }
  // The plan's own bus (its time within a few minutes of a live one), gone by the time you're there.
  const mine = times.find(t => Math.abs(t.at - l.dep) <= 6 * 60_000);
  if (mine && mine.at < ready - 60_000) return W(`即時：這班 ${mins(mine.at)} 分後到，趕不上`, `Live: this one comes in ${mins(mine.at)} min, too soon`);
  if (off === 3) return W('末班已過', 'Last one gone');
  if (off === 4) return W('今日未營運', 'Not running today');
  // Still to set off: its timetable time.
  return l.dep > now ? W(`時刻表 ${hm(l.dep)} 到站 · 還沒發車`, `Timetable: due ${hm(l.dep)} · not out yet`) : '';
}

// A plan's buses: the one you'd catch, when you'll be at its stop (the
// plan's time there), not the one that happens to be coming now. (Each
// stop's buses as a trip reads them, one ask a city for every plan at once,
// not TDX's search around each stop: an advanced ask apiece, never shared.)
async function liveLegs(p) {
  for (const [k, l] of p.legs.entries()) {
    if (l.mode !== 'bus' || !l.from?.lat) continue;
    if (l.dep > Date.now() + 90 * 60_000) break;
    try {
      const name = l.short || l.name;
      const { times, off } = liveTimes(await etaAround(l.from.lat, l.from.lon, 150), name);
      const text = liveLegText(l, times, off, Math.max(Date.now(), k ? p.legs[k - 1].arr : l.dep - 60_000));
      const el = document.querySelector(`[data-live="${CSS.escape(`${l.mode}|${name}|${l.from.lat}|${l.from.lon}`)}"]`);
      if (el && text) el.innerHTML = `${icon('live')} ${e(text)}`;
    } catch {}
  }
}

// The ways whose first ride is a bus coming soon: each checked live, and
// one whose bus comes before you can be at its stop (and no other of its
// line soon after) set aside (feedback: "即時：這班 1 分後到，
// 趕不上" was still listed).
export function busGone(p, times, now = Date.now()) {
  const k = p.legs.findIndex(l => l.mode !== 'walk');
  const l = p.legs[k];
  if (!l || l.mode !== 'bus') return false;
  const ready = (k ? p.legs[k - 1].arr : l.dep - 60_000) + Math.max(0, now - p.dep);
  if (times.some(t => t.at >= ready - 60_000 && t.at <= l.dep + 25 * 60_000)) return false;
  return times.some(t => Math.abs(t.at - l.dep) <= 6 * 60_000 && t.at < ready - 60_000);
}
async function dropGone(c, { draw = true } = {}) {
  const soon = (c.plans || []).filter(p => {
    const l = p.legs.find(x => x.mode !== 'walk');
    return !p.aboard && l?.mode === 'bus' && l.from?.lat && l.dep < Date.now() + 20 * 60_000;
  });
  let changed = false;
  await Promise.all(soon.slice(0, 8).map(async p => {
    try {
      const l = p.legs.find(x => x.mode !== 'walk');
      const { times } = liveTimes(await etaAround(l.from.lat, l.from.lon, 150), l.short || l.name);
      const gone = busGone(p, times);
      if (gone !== Boolean(p.gone)) (p.gone = gone), (changed = true);
    } catch {}
  }));
  if (draw && changed && card === c && !navFull()) renderCard();
}

// ---- Navigation ---------------------------------------------------------------------------------------

async function navigate(p, resume = null, { swap = false, said = '' } = {}) {
  if (!p) return;
  // A ride already being navigated isn't thrown away by a tap elsewhere (走過去,
  // 開始導航 on another plan): asked first, unless it's the new plan you asked
  // for from it (重新規劃, 改目的地).
  if (!resume && !swap && navigating() && !(card && card.to === replanTo)) {
    const n = navNow();
    const ok = await kit.ask({ title: W('取代目前的導航？', 'Replace current directions?'), body: W(`正在導航到 ${navDest(n).name || '目的地'}，開始新的會結束它。`, `You’re heading to ${navDest(n).name || 'a destination'}; starting new ones ends that.`), ok: W('開始新的導航', 'Start new'), cancel: W('繼續原本的', 'Keep current') });
    if (!ok) return;
  }
  replanTo = null;
  // (The trip it takes the place of, to go back to.)
  const snap = !resume && navigating() ? navSnap() : null;
  // (Swapped for the way that's on time: the trip goes on, whatever card is open.)
  const c = swap ? null : card;
  // A way picked over the one first shown (another plan, or a later
  // departure of it): its train kept as picked, never switched sooner.
  if (!resume && c?.plans?.length > 1 && (c.plans.indexOf(p) > 0 || Object.entries(c.choice || {}).some(([a, j]) => j === c.plans.indexOf(p) && Number(a) !== j))) p = pickedPlan(p, c.plans);
  closeResults({ keep: true });
  $('card').hidden = true;
  document.body.classList.add('ot-navigating');
  document.body.classList.toggle('ot-nav-min', Boolean(resume?.min));
  if (resume?.min) document.body.classList.remove('ot-planning');
  // (The map now fills the screen: its tiles for the new size.)
  map?.resize();
  msheet?.relayout();
  follows(!resume?.min);
  stopWatch();
  roadLegs(p);
  // The stops after this one ride with the plan (kept with it on the phone: on after the app is reopened).
  // And the stretches after them as planned: the whole trip navigated as one, filled in once they're planned.
  // (Its own way to the first ride begun now, not by a clock gone past it: nav.mjs ownWayNow.)
  if (!resume) p = ownWayNow(p);
  // The ways it was picked from that share its start: switched to under way (換條分支, branch.mjs).
  if (!resume && c?.plans?.length > 1) p = { ...p, branches: keepBranches(p, c.plans) };
  if (c?.then?.length) p = { ...p, then: c.then.map(x => ({ name: x.name || '', lat: x.lat, lon: x.lon, ...(x.gid ? { gid: x.gid } : {}) })), later: laterNow(restOf(c, p)) };
  startNav(p, {
    box: $('nav'),
    mini: $('nav-mini'),
    here: ctx.here,
    dest: c?.to,
    resume,
    push: setNavPush,
    swap30: bikeSwap(ctx.data.prefs),
    draw: (plan, i) => {
      // (Shrunk: the map is yours; the way comes back with the card.)
      if (navNow()?.min) return;
      navDraw(plan, i);
    },
    follow: pos => {
      ctx.here = { ...pos, at: pos.at ?? Date.now() };
      drawMe(ctx.here);
      // The stage you're at stays in view as you go (every few seconds; back a little after you've moved the map by hand).
      const n = navNow();
      if (navFollow && navFull() && n && Date.now() - viewAt > 5_000) navView(n.plan, n.i);
    },
    onAction: navAction,
    onBus: drawBus,
    seeing,
    onEnd: (how = {}) => {
      drawBus(null, null);
      // Arrived at a stop with places after it: on to the next (its plans from here, ready to go).
      const next = how.arrived && how.plan?.then?.length ? how.plan.then : null;
      // Arrived: one more toward the 十趟旅程 milestone.
      if (how.arrived) kit.milestone(ctx.q, 'transit');
      // Straight on, in one go (feedback): the next stretch as planned, the cards and the map never
      // taken down between them, the bar still a bar if it was one.
      const parked = Boolean(next) && parkedAt(how.plan);
      const q = next ? nextStretch(how.plan, parked, Date.now(), PLAN_V) : null;
      if (q) {
        closeCard();
        when = { by: 'now', at: null };
        clearTimeout(followBack);
        // (Begun late, stayed longer than planned: its first ride the first still made, the route kept.)
        navigate(q, null, { swap: true }).then(() => q.late && navCatchUp());
        if (how.min) shrinkNav(true);
        return ctx.status(W(`已抵達 ${how.arrived}，接著去 ${next[0].name || '下一站'}`, `Arrived at ${how.arrived}; next, ${next[0].name || 'the next stop'}`));
      }
      if (how.arrived) ctx.status(next ? W(`已抵達 ${how.arrived}，接著去 ${next[0].name || '下一站'}`, `Arrived at ${how.arrived}; next, ${next[0].name || 'the next stop'}`) : W(`已抵達 ${how.arrived}，導航結束`, `Arrived at ${how.arrived}`));
      // (Navigation over: the map no longer follows you, until 我的位置 is tapped.)
      follows(false);
      clearTimeout(followBack);
      $('nav').hidden = true;
      document.body.classList.remove('ot-navigating', 'ot-nav-min');
      $('nav-mini').innerHTML = '';
      map?.resize();
      msheet?.relayout();
      drawLayers();
      // Arrived: the trip's over, its card and its way off the map; ended by hand, back to the plans it came from.
      if (next) {
        closeCard();
        when = { by: 'now', at: null };
        // (On one YouBike kept, parked here: it rides on from here; its rental from when it really began, a stay included.)
        const kp = how.plan;
        // (The rental's real start when it's timed; else from the plan.)
        const since = parked ? (rental()?.at ?? (kp.rentAt != null ? (kp.rentAt >= kp.dep ? Date.now() - (kp.arr - kp.rentAt) : kp.rentAt) : null)) : null;
        const said = W(`接著去 ${next[0].name || '下一站'}`, `Next: ${next[0].name || 'the next stop'}`);
        // (No way on planned yet, its reads failing all along: planned from here with no card shown,
        // and navigated as soon as it's found; the card only when nothing is.)
        ctx.status(W(`已抵達 ${how.arrived}，正在找去 ${next[0].name || '下一站'} 的路…`, `Arrived at ${how.arrived}; finding the way to ${next[0].name || 'the next stop'}…`));
        return plan(null, next[0], { then: next.slice(1), keep: parked, since, go: said, quiet: true });
      }
      if (how.over) ctx.status(W('這趟已經結束了', 'That trip is over'));
      if (how.arrived || how.over || !card) return closeCard();
      // (Ended by hand: the trip's way off the map, whatever card is open; the plans it came from draw theirs again.
      // Reopened mid-trip, no card came with it: the line and its end had stayed.)
      map.lines('plan', []);
      planDraw++;
      setPlanMarks([]);
      $('card').hidden = false;
      renderCard();
      if (card.plans?.length) drawPlan(card.plans[card.sel >= 0 ? card.sel : 0], { fit: false });
    }
  });
  // (Its stretches after each stop: the card's once it has them, else planned now; laterFill.)
  if (p.then?.length) {
    const mine = navNow()?.plan;
    if (c?.restP && !mine.later?.length)
      Promise.race([c.restP, wait(30_000)])
        .catch(() => {})
        .then(() => {
          const later = navNow()?.plan === mine && !mine.later?.length ? restOf(c, p) : null;
          if (later?.length) laterIn(later);
          laterFill();
        });
    else laterFill();
  }
  if (snap) undoable(said || W('已換成新的走法', 'Switched to the new way'), snap);
  // (Only the way on the map now; fitted again once the page has its new
  // size: 換一條路 from the bar had left the old framing.)
  restoreNav();
}
// The way being navigated on the map, the step you're on lit; in view, that
// stage of the trip (nav.mjs stageView: a walk close up, a ride to its end).
// A train's way as drawn now (its stops along OpenStreetMap's track, 2026-11-07): one drawn before is drawn again.
const TRACK_V = 2;
function navDraw(plan, i) {
  if (!map) return;
  // (Following first: the marks are drawn for the map's own view, never left as a finger's.)
  navFollow = true;
  drawPlan(plan, { fit: false, lit: i });
  navView(plan, i);
  // A train changed on the way (another run taken, the one you're on found)
  // has lost its line: found again along the track, never left a straight
  // line across the country (feedback: a 自強 drawn 月港 → 彰化 straight, the rider's dot on the 海線
  // km off it, the trip didn't see them on board).
  // (And the stretches after a stop, planned once navigation had begun: their roads, never straight.)
  const need = tripLegs(plan).filter(needsRoad);
  if (need.length) {
    need.forEach(l => roadTried.set(l, { at: Date.now(), to: l.to }));
    roadLegs(plan)
      .then(() => {
        const n = navNow();
        if (n?.plan === plan && !n.min) drawPlan(plan, { fit: false, lit: n.i });
      })
      .catch(() => {});
  }
}
// Between the card on top and the one at the bottom: the stage you're at, you on it.
let viewAt = 0;
// The room on the map between navigation's cards.
function navPad() {
  const box = $('map').getBoundingClientRect();
  const tr = $('nav').querySelector('.ot-nav-top')?.getBoundingClientRect();
  const br = $('nav').querySelector('.ot-nav-bottom')?.getBoundingClientRect();
  // (On a wide screen both cards stand at the map's left: the trip goes right of them.)
  const side = sideMode() && (tr?.width || br?.width);
  const top = tr?.bottom;
  const bottom = br?.top;
  return side
    ? { top: 48, bottom: 48, left: Math.max(tr?.right || 0, br?.right || 0) - box.left + 36, right: 48 }
    : { top: Math.max(60, (top || box.top + 170) - box.top + 24), bottom: Math.max(60, box.bottom - (bottom || box.bottom - 150) + 24), left: 36, right: 36 };
}
function navView(plan, i, tries = 0) {
  // (Not while the app is away: no size to fit into.)
  if (document.visibilityState !== 'visible') return;
  viewAt = Date.now();
  const n = navNow();
  // (A step ahead looked at: that step alone, not you far off on another.)
  const pts = seeing() ? busView(liveBus, liveStop, n?.pos || ctx.here) : stageView(plan, i, n?.phase, n?.ahead ? null : n?.pos || ctx.here, legPath, n?.ride ? { ...n.ride, next: n.next } : null);
  if (!pts.length) return;
  const done = map.fit(pts, navPad());
  // (No room yet, the page still laying out: again in a moment, never zoomed out to the island.)
  if (done === false && tries < 6) setTimeout(() => {
    const m = navNow();
    if (m && navFollow && navFull() && Date.now() - viewAt >= 400) navView(m.plan, m.i, tries + 1);
  }, 500);
}
// Navigating, the map keeps the rest of the trip in view as you go; moved or
// zoomed by a finger (or tapped) it stops, and 10 s after the last touch it
// comes back to the trip (like a phone's own maps).
let navFollow = true;
let followBack = 0;
function dragged() {
  // Not navigating (or shrunk): a finger on the map means you're looking somewhere else; it stays there (a late first fix included).
  if (!navFull()) {
    follows(false);
    centered = true;
    return;
  }
  const was = navFollow;
  navFollow = false;
  // (Looking round: the trip's own YouBike stations with their counts.)
  const n0 = navNow();
  if (was && n0) drawPlan(n0.plan, { fit: false, lit: n0.i });
  clearTimeout(followBack);
  followBack = setTimeout(() => {
    if (!navFull()) return;
    navFollow = true;
    const n = navNow();
    if (n) navDraw(n.plan, n.i);
  }, 10_000);
}

// Shrunk to the bar above the tabs (the map, search and the other tabs are
// yours; navigation goes on), or back to its card on the map.
function shrinkNav(on) {
  if (!navigating()) return;
  setNavMin(on);
  document.body.classList.toggle('ot-nav-min', on);
  // (Shrunk, the map is yours: the bus mark off; back, on again.)
  drawBus(liveBus, liveStop ? { stops: [liveStop], i: 0 } : null);
  msheet?.relayout();
  if (on) {
    follows(false);
    document.body.classList.remove('ot-planning');
    drawLayers();
    return;
  }
  // Back: one way in, as navigation draws itself (feedback: back
  // from the bar, the map's focus was off): the map's own follow stopped (it
  // re-centred on you over the trip), the map following the trip again
  // whatever a finger did meanwhile, the stage fitted now and again once the
  // page has its new size.
  ctx.goTab('map');
  closeResults();
  $('card').hidden = true;
  stopWatch();
  follows(true);
  restoreNav();
}
function restoreNav() {
  clearTimeout(followBack);
  navFollow = true;
  map?.resize();
  msheet?.relayout();
  const n = navNow();
  if (n) navDraw(n.plan, n.i);
  drawLayers();
  setTimeout(refitNav, 350);
  // (Opened again after the app was swiped away: the cards and the map only
  // have their size once the loading screen lifts; framed again then, the same
  // as a tap on the step you're at, never left zoomed out: feedback.)
  ready.then(() => setTimeout(refitNav, 300));
}
// The step you're at framed again as the map's own view (navView), if it's being followed.
function refitNav() {
  const m = navNow();
  if (!m || !navFull() || !navFollow) return;
  map?.resize();
  navView(m.plan, m.i);
}

// What the navigation card asks for: back to it (the bar), 調整行程, a new plan from here.
let cardsTimer = 0;
// The bus you're waiting for, where its GPS says (nav.mjs onBus, navlive.mjs
// pickBus; feedback): a mark in the route's colour with its plate, moved at
// each bus beat (30 s); none without a fix, gone once you're on it or the trip ends.
let liveBus = null;
let liveStop = null;
let busRoute = null; // its leg's { uid, dir, city }: the road it comes by
// 看車: the map kept on the bus and your stop as it comes, while you wait at
// the stop. By itself once the bus is this near (metres); before that, or
// not wanted, as its button says (12-29: one look and the map went back
// to the stop, the bus off its edge 400 m away).
const SEE_M = 1200;
let seePick = null; // the button's, for this bus: true, false; null: by itself
function seeing() {
  const n = navNow();
  if (!liveBus || liveStop?.lat == null || !navFull() || !n || n.ahead || n.phase === 'on' || n.plan.legs[n.i]?.mode !== 'bus') return false;
  return seePick ?? meters(liveBus.lat, liveBus.lon, liveStop.lat, liveStop.lon) <= SEE_M;
}
function drawBus(b, rs) {
  const was = seeing();
  const stop = b && rs ? rs.stops[rs.i] || null : null;
  if (!b || stop?.uid !== liveStop?.uid) seePick = null;
  liveBus = b;
  liveStop = stop;
  const n = navNow();
  const l = n ? n.plan.legs.find((x, k) => k >= n.i && x.mode === 'bus') : null;
  const c = l ? legColor(l) : 'var(--q-green)';
  const show = b && navFull();
  busRoute = l?.route || busRoute;
  map?.layer('livebus').set(show ? [{ id: 'livebus', lat: b.lat, lon: b.lon, cls: 'livebus', z: 40, html: `<span class="ot-livebus" style="--c:${e(c)}">${icon('bus')}${b.plate ? `<b>${e(b.plate)}</b>` : ''}</span>` }] : []);
  // The road it has left to your stop, dotted (its ride with you is the solid line).
  if (!show || !stop) map?.lines('livebus', []);
  else
    busWay({ from: b, to: stop }, busRoute)
      .catch(() => null)
      .then(road => liveBus === b && navFull() && map?.lines('livebus', road?.length > 1 ? [{ pts: road, color: c, width: 5, dash: true, z: 4 }] : []));
  // (Kept in view as it moves; back on the stop when it's gone.)
  if (n && navFollow && navFull() && (seeing() || was)) navView(n.plan, n.i);
}

function navAction(a, info) {
  if (a === 'open') return shrinkNav(false);
  // (The step you're on, tapped: the map back on it.)
  if (a === 'view') {
    const n = navNow();
    viewAt = 0;
    return n && navView(n.plan, n.i);
  }
  // A step after a stop tapped (feedback: "trip after my stop … can't be viewed"):
  // the map on it, its YouBike stations with their counts, as a finger moving the map
  // would (back on the trip by itself 10 s later); navigation stays on the step you're at.
  if (a === 'peek' && info) {
    const pts = [info.from, ...legPath(info).map(([lat, lon]) => ({ lat, lon })), info.to].filter(x => x?.lat != null);
    if (!pts.length || !navFull()) return;
    dragged();
    viewAt = Date.now();
    // (Its roads, if it was still a straight line.)
    const n = navNow();
    if (n && needsRoad(info)) roadLegs(n.plan).then(() => navNow() === n && !navFollow && drawPlan(n.plan, { fit: false, lit: n.i })).catch(() => {});
    return map.fit(pts, navPad());
  }
  // 看車: on (the map on the bus and your stop, and with it as it comes) or off
  // (the stop alone). The map moved by a finger meanwhile: back on the bus first.
  if (a === 'seebus') {
    if (!liveBus || !navFull()) return;
    seePick = !(seeing() && navFollow);
    clearTimeout(followBack);
    navFollow = true;
    const n = navNow();
    if (n) navView(n.plan, n.i);
    return redrawNav();
  }
  if (a === 'apps') return suite.openSwitcher?.();
  if (a === 'more') return navMore();
  if (a === 'replan') return replanFromHere({ now: Boolean(info?.aboard) });
  if (a === 'fastest') return navFastest(info);
  // 最快 tapped on the trouble card: that way, navigated on as this trip.
  if (a === 'take' && info) {
    const n = navNow();
    return navigate({ ...info, dest: n?.plan.dest || info.dest, then: n?.plan.then || info.then, ...(n?.plan.deadline ? { deadline: n.plan.deadline } : {}) }, null, { swap: true });
  }
  if (a === 'stayed') return stayedOn(info);
  if (a === 'rest') return restAfter(info);
  if (a === 'later') return laterFill();
  if (a === 'changed' && info) return undoable(info.text, info.snap);
  // Its cards grew, shrank or folded (the stops on board coming in, a fold):
  // the stage fitted again in the room left, so you're never under a card.
  if (a === 'cards') {
    // (What the app says stands over the bottom card, never on its steps.)
    document.body.style.setProperty('--ot-nav-h', `${$('nav').querySelector('.ot-nav-bottom')?.offsetHeight || 0}px`);
    clearTimeout(cardsTimer);
    cardsTimer = setTimeout(() => {
      const n = navNow();
      if (n && navFollow && navFull()) navView(n.plan, n.i);
    }, 150);
    return;
  }
}
// 最快 for the trouble card (nav.mjs, trouble.mjs): the ways from where you
// are now, the whole plan (steady.mjs settled), never a YouBike to a bus
// further on (feedback); the quickest, unless it's the run 下一班 is.
let fastBusy = false;
async function navFastest({ next = null } = {}) {
  const n = navNow();
  const here = n?.pos || ctx.here;
  if (!n || !here || fastBusy) return navBest(null);
  fastBusy = true;
  let best = null;
  try {
    const from = { name: HERE, lat: here.lat, lon: here.lon };
    const r = await settled(await planTrip(ctx.data, from, navDest(n), { modes: tripModes, ebike: ebikeNow(), chase: false }));
    best = fastest(r?.plans, next, Date.now());
  } catch {
  } finally {
    fastBusy = false;
  }
  if (navNow()?.plan === n.plan) navBest(best);
}
const navDest = n => n.plan.dest || n.plan.legs.at(-1).to;
// A trip's stops after its first place, at most.
const MAX_STOPS = 3;
// From where you are now to the same place: the ways now, to look at while
// this one goes on; 開始導航 on one replaces it.
let replanTo = null;
// `now`: leaving now whatever the trip was timed by (on a ride that isn't the
// plan's: planned from that ride, aboard.mjs, which only a now search does).
function replanFromHere({ now = false } = {}) {
  const n = navNow();
  if (!n) return;
  replanTo = navDest(n);
  shrinkNav(true);
  ctx.goTab('map');
  // (To be there by a time: still by it, from here.)
  when = n.plan.deadline > Date.now() && !now ? { by: 'arrive', at: n.plan.deadline } : { by: 'now', at: null };
  // (From a trip under way: the usual ways, never a YouBike further on to chase a bus: feedback.)
  plan(null, replanTo, { then: n.plan.then ?? [], noChase: true });
}
// 調整行程, one sheet for everything that changes the trip under way (12-29: a ⋯ of rows, each opening
// another sheet, was hard to use, and walking instead of the YouBike two taps down it). First the other
// ways that part from this one ahead of you, each with when it has you there from now, one tap to go
// that way (branch.mjs; a YouBike walked instead said so); then the tools as tiles.
const branchGlyph = b => {
  const l = b.legs.slice(b.kind === 'off' ? b.n + 1 : b.n).find(x => isRide(x) || x.mode === 'bike' || x.foot) || { mode: 'walk' };
  const mode = isRide(l) ? (COLOR[l.mode] ? l.mode : 'bus') : l.mode;
  return mode === 'bike' ? bikeTile('sm') : tile(COLOR[mode] ? mode : 'rail', COLOR[mode] || COLOR.tra, 'sm');
};
const onlyWalk = b => !b.legs.slice(b.n).some(l => isRide(l) || l.mode === 'bike');
function navMore() {
  const n = navNow();
  if (!n) return;
  const ways = navBranches();
  const eta = navEta();
  const row = (b, k) => {
    const diff = Math.round((b.arr - eta) / 60_000);
    const vs = diff === 0 ? W('一樣快', 'Same time') : diff < 0 ? W(`早 ${-diff} 分`, `${-diff} min sooner`) : W(`晚 ${diff} 分`, `${diff} min later`);
    const where = b.kind === 'here' ? W('從這裡', 'From here') : b.kind === 'off' ? W(`改在 ${b.at} 下車`, `Off at ${b.at}`) : W(`到 ${b.at} 後`, `From ${b.at}`);
    return pickRow({ attrs: `data-b="${k}"`, mark: branchGlyph(b), title: onlyWalk(b) ? W('走路，不騎 YouBike', 'Walk, no YouBike') : branchWay(b), small: `${where}・${W(`${hm(b.arr)} 到`, `there ${hm(b.arr)}`)}`, value: vs });
  };
  const tools = [
    navCanPick() && { icon: icon('clock'), color: '#0d9488', name: W('改搭別班', 'Another departure'), data: { m: 'times' } },
    isRide(n.plan.legs[n.i]) && n.ride && { icon: icon('bell'), color: COLOR.metro, name: W('改下車站', 'Change stop'), data: { m: 'off' } },
    { icon: icon('route'), color: COLOR.route, name: W('重新規劃', 'New route'), data: { m: 'replan' } },
    { icon: icon('pin'), color: COLOR.place, name: W('編輯行程', 'Edit trip'), data: { m: 'edit' } },
    { icon: icon('down'), color: COLOR.walk, name: W('縮小', 'Minimize'), data: { m: 'min' } }
  ];
  const d = sheet(`${sheetHead(W('調整行程', 'Change trip'), e(W(`到 ${navDest(n).name || '目的地'}・${hm(eta)} 抵達`, `To ${navDest(n).name || 'destination'}・${hm(eta)}`)))}
    ${ways.length ? `${kitUI.sectionHeadHtml(W('換走法', 'Other ways'))}<div class="q-rowcard ot-ways">${ways.map(row).join('')}</div>` : ''}
    ${kitUI.tileGridHtml(tools, { cls: 'ot-nav-tools' })}`);
  d.addEventListener('click', ev => {
    const k = ev.target.closest('[data-b]')?.dataset.b;
    if (k != null) {
      d.shut();
      const b = ways[Number(k)];
      const way = onlyWalk(b) ? W('走路', 'walking') : branchWay(b);
      const snap = navSnap();
      if (navBranch(b)) undoable(b.kind === 'off' ? W(`改在 ${b.at} 下車`, `Getting off at ${b.at} instead`) : W(`改成${way}`, `Now: ${way}`), snap);
      return;
    }
    const m = ev.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    d.shut();
    if (m === 'min') return shrinkNav(true);
    if (m === 'replan') return replanFromHere();
    if (m === 'off') return changeOffSheet();
    if (m === 'times') return navPickTimes();
    if (m === 'edit') return editTripSheet();
  });
}

// A change made to the trip under way, said with 復原: back to the trip as it was, on the step you're at.
function undoable(text, snap) {
  if (!snap) return ctx.status(text);
  kitUI.toast(text, {
    ms: 10_000,
    action: {
      label: W('復原', 'Undo'),
      onTap: () => {
        if (!navigating()) return;
        navigate(snap.plan, { i: snap.i, phase: snap.phase, reached: snap.reached });
        ctx.status(W('已改回原本的行程', 'Back to the trip as it was'));
      }
    }
  });
}
// The trip under way as nav-edit.mjs reads it.
const editNow = () => {
  const n = navNow();
  return n && { ...n, here: n.pos || ctx.here, from: n.ride ? Math.max(n.ride.i + 1, n.phase === 'on' ? nextOf(n) : 0) : 0, stopAt: navStopAt, bike: Boolean(rental()) || n.plan.legs.slice(0, n.i + 1).some(l => l.mode === 'bike' && l.park) || n.plan.legs[n.i]?.kept };
};
function putIn(r, said) {
  if (r.how === 'new') {
    const p = navNow()?.plan;
    return navigate({ ...r.plan, later: laterNow(r.plan.later), ...(p?.deadline > Date.now() ? { deadline: p.deadline } : {}) }, null, { swap: true, said });
  }
  const snap = navSnap();
  if (r.dest) navRetarget(r.dest, r.then);
  if (r.how === 'off') r.k == null ? navRest(r.rest) : navChangeOff(r.k, r.rest);
  if (r.later?.length) laterIn(r.later, { replace: true });
  undoable(said, snap);
}
// A change to the trip under way, shown in its sheet (`.ot-edit-out`) before it's made: when you'd be
// there, against now, and the way; 改成這樣 puts it in, 不改 leaves the trip as it was, and so does
// nothing found (12-29: each tap had changed the trip at once, no telling to what).
function changeOut(d) {
  const box = d.querySelector('.ot-edit-out');
  let ask = 0;
  let last = null;
  const at = n => `${n.i}|${n.phase}`;
  const show = async (find, said) => {
    const k = ++ask;
    last = { find, said };
    box.innerHTML = `<p class="ot-edit-wait" role="status"><i class="spinner" aria-hidden="true"></i>${W('正在找新的走法，原本的導航照常', 'Finding the new way; your directions go on')}</p>`;
    box.scrollIntoView?.({ block: 'nearest' });
    const n = editNow();
    const r = n ? await find(n).catch(() => null) : null;
    if (k !== ask || !d.open) return;
    if (!n || navNow()?.plan !== n.plan) return d.shut();
    if (!r) {
      box.innerHTML = `<p class="ot-edit-none"><b>${W('找不到走法', 'No way found')}</b>${W('原本的行程沒有變', 'Your trip is unchanged')}</p><div class="ot-sheet-acts"><button class="q-btn tint" type="button" data-out="no">${W('不改', 'Keep')}</button><button class="q-btn primary" type="button" data-out="again">${W('再找一次', 'Try again')}</button></div>`;
      return;
    }
    Object.assign(last, { r, at: at(n), t: Date.now() });
    const drift = r.how === 'after' ? Math.max(0, navEta() - n.plan.arr) : 0;
    const arr = r.arr + drift;
    const diff = Math.round((arr - laterEnd(n.plan, navEta())) / 60_000);
    const vs = diff === 0 ? W('和原本一樣', 'same as now') : diff < 0 ? W(`比原本早 ${-diff} 分`, `${-diff} min sooner`) : W(`比原本晚 ${diff} 分`, `${diff} min later`);
    box.innerHTML = `<div class="ot-edit-res"><p><b>${hm(arr)}</b><span>${W('抵達', 'arrival')}・${vs}</span></p><span class="ot-legs">${legChips(r.legs)}</span></div><div class="ot-sheet-acts"><button class="q-btn tint" type="button" data-out="no">${W('不改', 'Keep as is')}</button><button class="q-btn primary" type="button" data-out="yes">${W('改成這樣', 'Change to this')}</button></div>`;
    fitLegs(box);
    box.scrollIntoView?.({ block: 'nearest' });
  };
  d.addEventListener('click', ev => {
    const what = ev.target.closest('[data-out]')?.dataset.out;
    if (!what || !last) return;
    if (what === 'no') return d.shut();
    if (what === 'again') return show(last.find, last.said);
    const n = editNow();
    if (!n) return d.shut();
    // (You've moved on since it was found, or it's been a while: found again from here, shown again.)
    if (at(n) !== last.at || Date.now() - last.t > 120_000 || (last.r.how === 'off' && last.r.k != null && last.r.k < n.from)) return show(last.find, last.said);
    d.shut();
    putIn(last.r, last.said);
  });
  return { show, clear: () => (ask++, (last = null), (box.innerHTML = '')) };
}

// 編輯行程, navigating: the places still to go (where you're heading first, then the rest) as one card of
// numbered rows, each changed with a tap, taken off with its ×, put in order by its grip, a stop added
// first or last under it. The list is a draft: what it comes to is found and shown under it (changeOut).
function editTripSheet() {
  navHere();
  const n = navNow();
  if (!n) return;
  const was = [navDest(n), ...(n.plan.then || [])];
  let list = was.slice();
  const d = sheet(`${sheetHead(W('編輯行程', 'Edit trip'), W('改好會先告訴你幾點到，再決定要不要改', 'You see when you’d arrive before anything changes'))}
    <div class="q-rowcard ot-edit"></div>
    <div class="ot-stop-adds"><button class="q-chip" type="button" data-ed-add="first">${icon('plus')}${W('先去別處', 'Somewhere first')}</button><button class="q-chip" type="button" data-ed-add="last">${icon('plus')}${W('最後再去', 'One more last')}</button></div>
    <div class="ot-edit-out"></div>`);
  const rows = d.querySelector('.ot-edit');
  const out = changeOut(d);
  const name = p => e(p.name || W('地點', 'Place'));
  const draw = () => {
    const many = list.length > 1;
    rows.innerHTML = list
      .map((p, k) => `<div class="q-ritem ot-stop" data-q-key="${k}"><button class="ot-stop-pick" type="button" data-ed="${k}" aria-label="${W('換掉', 'Change')} ${name(p)}"><b class="ot-stop-n${k ? '' : ' now'}">${k + 1}</b><span class="q-ritem-text"><span class="q-ritem-title">${name(p)}</span><small>${k === 0 ? W('先去', 'First') : k === list.length - 1 ? W('終點', 'Last stop') : W('接著去', 'Then')}</small></span></button>${many ? `<button class="ot-stop-x" type="button" data-ed-x="${k}" aria-label="${W('拿掉', 'Remove')} ${name(p)}">${icon('x')}</button>${kitUI.gripHtml(W(`拖曳排序：${p.name || ''}`, `Reorder ${p.name || ''}`))}` : ''}</div>`)
      .join('');
    d.querySelector('.ot-stop-adds').hidden = list.length > MAX_STOPS;
    if (many)
      kitUI.reorder(rows, {
        label: W('順序', 'Order'),
        onChange: keys => {
          list = keys.map(k => list[Number(k)]);
          changed();
        }
      });
  };
  const changed = () => {
    draw();
    const same = list.length === was.length && list.every((p, k) => p.lat === was[k].lat && p.lon === was[k].lon);
    if (same) return out.clear();
    const to = list.slice();
    const word = to.map(p => p.name || W('地點', 'Place')).join(' → ');
    out.show(x => findEdit(x, to, navDeps()), W(`行程改成 ${word}`, `Trip changed: ${word}`));
  };
  d.addEventListener('click', async ev => {
    const x = ev.target.closest('[data-ed-x]')?.dataset.edX;
    const k = ev.target.closest('[data-ed]')?.dataset.ed;
    const add = ev.target.closest('[data-ed-add]')?.dataset.edAdd;
    if (x != null) {
      list = list.filter((_, j) => j !== Number(x));
      return changed();
    }
    if (k == null && !add) return;
    const pt = await pickPoint(add === 'first' ? W('先去哪裡', 'Where first?') : add === 'last' ? W('最後再去哪裡', 'Where last?') : W('改去哪裡', 'Where instead?'), { onMap: false });
    if (!pt || pt.here || !d.open) return;
    const p = { name: pt.name, lat: pt.lat, lon: pt.lon, ...(pt.gid ? { gid: pt.gid } : {}) };
    list = add === 'first' ? [p, ...list] : add === 'last' ? [...list, p] : list.map((q, j) => (j === Number(k) ? p : q));
    changed();
  });
  draw();
}

// 改下車站: the ride's stops from the next one to the end of its way, each with when it's there; one
// tapped, what getting off there comes to is shown (changeOut), then made.
function changeOffSheet() {
  navHere();
  const n = navNow();
  const rs = n?.ride;
  if (!rs) return;
  const from = Math.max(rs.i + 1, n.phase === 'on' ? nextOf(n) : rs.i + 1);
  let pick = rs.j;
  const d = sheet(`${sheetHead(W('改下車站', 'Change stop'), W('點一站，先看幾點到', 'Tap a stop to see when you’d arrive'))}<div class="q-rowcard ot-offs"></div><div class="ot-edit-out"></div>`);
  const out = changeOut(d);
  const draw = () =>
    (d.querySelector('.ot-offs').innerHTML = rs.stops
      .map((x, k) => (k < from ? '' : pickRow({ attrs: `data-k="${k}"`, title: x.name, small: k === rs.j ? W('現在的下車站', 'Current stop') : '', value: navStopAt(k) ? hm(navStopAt(k)) : '', on: k === pick })))
      .join(''));
  draw();
  d.querySelector('.ot-pick.on')?.scrollIntoView?.({ block: 'center' });
  d.addEventListener('click', ev => {
    const k = Number(ev.target.closest('[data-k]')?.dataset.k ?? NaN);
    if (!Number.isFinite(k)) return;
    pick = k;
    draw();
    if (k === rs.j) return out.clear();
    const stop = rs.stops[k];
    out.show(x => findOff(x, navDest(x), x.plan.then || [], navDeps(), k), W(`改在 ${stop.name} 下車`, `Getting off at ${stop.name}`));
  });
}
// Still on the bus (or train) past your stop: off at the next one (`k`), the rest from there.
async function stayedOn({ k, was, stop }) {
  const n = navNow();
  if (!n?.ride) return;
  ctx.status(W(`過了 ${was}：改在 ${stop.name} 下車，重新規劃之後的路…`, `Past ${was}: off at ${stop.name}, replanning…`));
  const at = navStopAt(k) ?? Date.now();
  let q = null;
  // (The way it had is behind you now: asked again when it couldn't be read, a walk the last resort.)
  for (const ms of [0, 5000, 15_000]) {
    if (ms) await wait(ms);
    if (navNow()?.plan !== n.plan) return;
    if ((q = await hop(stop, navDest(n), at, navDeps()))) break;
  }
  if (navNow()?.plan !== n.plan) return ctx.status('');
  navChangeOff(k, (q || walkPlan(stop, navDest(n), at)).legs);
  ctx.status(W(`過了 ${was}：改在 ${stop.name} 下車`, `Past ${was}: off at ${stop.name}`));
}
// A ride ahead with none left to catch from where it boards (started half
// way, the trip's times put right): the rest of the trip planned again from
// there, leaving when you'll be there. (Nothing found: the trip as it is.)
async function restAfter({ k, at }) {
  const n = navNow();
  const from = n?.plan.legs[k]?.to;
  if (!from || from.lat == null) return;
  const q = await hop(from, navDest(n), at ?? Date.now(), navDeps());
  if (q && navNow()?.plan === n.plan) navRest(q.legs, k);
}
const nextOf = n => {
  const rs = n.ride;
  // (The stop navigation follows you to, when it knows it: the nearest stop to you was the
  // wrong one on a way that loops back past itself (晨光7號支 round 楓林), and 改下車站 then
  // offered only stops after the one you're getting off at; feedback.)
  if (n.next != null && n.phase === 'on') return Math.max(rs.i + 1, Math.min(n.next, rs.stops.length - 1));
  let best = rs.i + 1;
  if (n.pos) {
    let bd = Infinity;
    // (Up to your stop: past it, a way looping back can come nearer you.)
    for (let k = rs.i; k <= Math.min(rs.j ?? Infinity, rs.stops.length - 1); k++) {
      const d = meters(n.pos.lat, n.pos.lon, rs.stops[k].lat, rs.stops[k].lon);
      if (d < bd) [best, bd] = [k + 1, d];
    }
  }
  return Math.min(best, rs.stops.length - 1);
};
// ---- Saving a trip (釘選行程): a name, an optional time, maybe every weekday ------------------------------

// A point's name for a trip's end: one of your places within 300 m, else as given.
const endName = (pt, name) => ctx.data.places.map(p => ({ p, d: meters(pt.lat, pt.lon, p.lat, p.lon) })).filter(x => x.d <= 300).sort((a, b) => a.d - b.d)[0]?.p.name || name;
function saveTripSheet(c, { edit = null } = {}) {
  // From where you are: that spot, kept (the trip's own start, for its way
  // back and to plan from it wherever you are). 目前位置
  // ("wherever I am") only when picked so.
  let from = edit ? edit.from : c.from?.lat != null ? { name: c.fromHere ? endName(c.from, W('出發地', 'Start')) : c.from.name, lat: c.from.lat, lon: c.from.lon } : null;
  let to = edit ? edit.to : { name: c.to.name, lat: c.to.lat, lon: c.to.lon };
  // Planned for another day (出發時間 picked on the plans): that day only, at that time, already filled in.
  const later = !edit && when.by !== 'now' && when.at && tw(when.at).date !== tw().date ? when : null;
  const x = edit || { name: to.name, time: later ? tw(later.at).hm : '', by: later?.by === 'arrive' ? 'arrive' : 'depart', days: [], back: '', alt: [], date: later ? tw(later.at).date : '' };
  let date = x.date || '';
  if (!edit && ctx.data.saved.length >= MAX_SAVED) return ctx.status(W(`最多 ${MAX_SAVED} 個行程`, `Up to ${MAX_SAVED} trips`));
  const days = new Set(x.days);
  // Days whose times differ: one row each (平日 07:30, but 週三 09:10).
  const alt = (x.alt || []).map(a => ({ days: new Set(a.days), time: a.time, back: a.back }));
  const WD = en ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : [...'日一二三四五六'];
  const d = sheet(`${sheetHead(edit ? W('編輯行程', 'Edit trip') : W('釘選行程', 'Pin trip'), '', tile('route', COLOR.route))}
    <div class="ot-field"><span>${W('從哪裡到哪裡', 'From and to')}</span><div class="q-rowcard" id="st-ends"></div></div>
    <label class="ot-field"><span>${W('名稱', 'Name')}</span><input id="st-name" maxlength="24" value="${e(x.name)}" placeholder="${W('上學、回家', 'School, Home')}"></label>
    <div class="ot-field"><span>${W('每週這幾天（可不選）', 'Days each week (optional)')}</span><div class="q-chips ot-weekdays" id="st-days"></div>
      <div class="q-chips ot-quick"><button class="q-chip" type="button" data-quick="12345">${W('平日', 'Weekdays')}</button><button class="q-chip" type="button" data-quick="0123456">${W('每天', 'Daily')}</button><button class="q-chip" type="button" data-quick="06">${W('週末', 'Weekends')}</button><button class="q-chip" type="button" data-quick="">${W('不固定', 'Any')}</button></div></div>
    <label class="ot-field"><span>${W('或只在這一天（之後自動移除）', 'Or one day only (removed after)')}</span><input id="st-date" type="date" min="${tw().date}" value="${e(date)}"></label>
    <div class="ot-field"><span>${W('時間（可不填）', 'Time (optional)')}</span><div class="ot-times"><select id="st-by"><option value="depart" ${x.by === 'depart' ? 'selected' : ''}>${W('出發', 'Leave')}</option><option value="arrive" ${x.by === 'arrive' ? 'selected' : ''}>${W('抵達', 'Arrive')}</option></select><input id="st-time" type="time" value="${e(x.time)}"></div>
      <div class="ot-times"><span class="ot-times-l wide">${W('回程出發', 'Return at')}</span><input id="st-back" type="time" value="${e(x.back)}" aria-label="${W('回程時間', 'Return time')}"></div></div>
    <div id="st-alt" class="ot-field"></div>
    <div class="ot-sheet-acts">${edit ? `<button class="q-btn" type="button" data-del="1">${icon('trash')} ${W('刪除', 'Delete')}</button>` : ''}<button class="q-btn primary" type="button" data-save="1">${W('儲存', 'Save')}</button></div>`);
  const drawDays = () =>
    (d.querySelector('#st-days').innerHTML = WD
      .map((n, i) => `<button class="q-chip" type="button" data-day="${i}" aria-pressed="${days.has(i)}">${n}</button>`)
      .join(''));
  const drawAlt = () => {
    const box = d.querySelector('#st-alt');
    if (!days.size) return (box.innerHTML = '');
    box.innerHTML = `${alt
      .map(
        (a, k) => `<div class="ot-alt"><div class="ot-alt-top"><div class="q-chips ot-weekdays small">${WD
          .map((n, i) => (days.has(i) ? `<button class="q-chip" type="button" data-alt-day="${k}:${i}" aria-pressed="${a.days.has(i)}">${n}</button>` : ''))
          .join('')}</div><button class="q-icon-btn" type="button" data-alt-del="${k}" aria-label="${W('移除', 'Remove')}">${icon('trash')}</button></div><div class="ot-times"><span class="ot-times-l">${W('去', 'Go')}</span><input type="time" data-alt-time="${k}" value="${e(a.time)}" aria-label="${W('這幾天的時間', 'Time these days')}"><span class="ot-times-l">${W('回', 'Back')}</span><input type="time" data-alt-back="${k}" value="${e(a.back)}" aria-label="${W('這幾天的回程', 'Return these days')}"></div></div>`
      )
      .join('')}${alt.length < 4 ? `<button class="q-more ot-link" type="button" data-alt-add="1">${icon('plus')}<span>${W('某幾天時間不一樣', 'Different times some days')}</span></button>` : ''}`;
  };
  const drawEnds = () =>
    (d.querySelector('#st-ends').innerHTML =
      pickRow({ attrs: 'data-end="from"', mark: tile('pin', COLOR.route, 'sm'), title: from ? from.name : HERE, small: from ? W('出發', 'From') : W('出發：每次從你在的地方', 'From: wherever you are') }) +
      pickRow({ attrs: 'data-end="to"', mark: tile('pin', COLOR.place, 'sm'), title: shown(to.name), small: W('目的地', 'To') }));
  drawEnds();
  drawDays();
  drawAlt();
  d.addEventListener('input', ev => {
    const t = ev.target;
    // One day picked: not every week (and the other way round, below).
    if (t.id === 'st-date') {
      date = t.value;
      if (date) {
        days.clear();
        alt.length = 0;
        drawDays();
        drawAlt();
      }
    }
    if (t.dataset.altTime) alt[Number(t.dataset.altTime)].time = t.value;
    if (t.dataset.altBack) alt[Number(t.dataset.altBack)].back = t.value;
  });
  d.addEventListener('click', async ev => {
    const end = ev.target.closest('[data-end]')?.dataset.end;
    if (end) {
      const pt = await pickPoint(end === 'from' ? W('從哪裡出發', 'From where?') : W('要去哪裡', 'Where to?'), { here: end === 'from', onMap: false });
      if (!pt || (pt.here && end === 'to')) return;
      if (end === 'from') from = pt.here ? null : { name: pt.name, lat: pt.lat, lon: pt.lon };
      else to = { name: pt.name, lat: pt.lat, lon: pt.lon };
      return drawEnds();
    }
    const day = ev.target.closest('[data-day]');
    const quick = ev.target.closest('[data-quick]');
    if (day || quick) {
      if (quick) {
        days.clear();
        for (const ch of quick.dataset.quick) days.add(Number(ch));
      } else {
        const k = Number(day.dataset.day);
        days.has(k) ? days.delete(k) : days.add(k);
      }
      for (const a of alt) for (const k of [...a.days]) if (!days.has(k)) a.days.delete(k);
      if (days.size) {
        date = '';
        d.querySelector('#st-date').value = '';
      }
      drawDays();
      return drawAlt();
    }
    const ad = ev.target.closest('[data-alt-day]');
    if (ad) {
      const [k, i] = ad.dataset.altDay.split(':').map(Number);
      if (alt[k].days.has(i)) alt[k].days.delete(i);
      else {
        // A day is in one row only.
        alt.forEach(a => a.days.delete(i));
        alt[k].days.add(i);
      }
      return drawAlt();
    }
    if (ev.target.closest('[data-alt-add]')) {
      alt.push({ days: new Set(), time: '', back: '' });
      return drawAlt();
    }
    const del = ev.target.closest('[data-alt-del]');
    if (del) {
      alt.splice(Number(del.dataset.altDel), 1);
      return drawAlt();
    }
    if (ev.target.closest('[data-del]')) {
      const before = ctx.data.saved;
      ctx.data.saved = ctx.data.saved.filter(y => y.id !== edit.id);
      ctx.save();
      d.shut();
      ctx.refreshTabs?.();
      ctx.removed(W('已刪除行程', 'Trip deleted'), 'saved', before);
      return;
    }
    if (!ev.target.closest('[data-save]')) return;
    const clean = cleanSaved({
      id: edit?.id,
      picks: edit?.picks,
      name: d.querySelector('#st-name').value.trim() || to.name,
      from,
      to,
      time: d.querySelector('#st-time').value,
      by: d.querySelector('#st-by').value,
      days: [...days],
      date: days.size ? '' : date,
      back: d.querySelector('#st-back').value,
      alt: alt.map(a => ({ days: [...a.days], time: a.time, back: a.back }))
    });
    if (!clean) return;
    ctx.data.saved = edit ? ctx.data.saved.map(y => (y.id === edit.id ? clean : y)) : [...ctx.data.saved, clean];
    ctx.save();
    d.shut();
    ctx.status(edit ? W('已更新行程', 'Trip updated') : clean.date && clean.date > addDays(tw().date, 1) ? W(`已儲存 ${clean.date.slice(5).replace('-', '/')} 的行程：前一天起出現在「交通」`, `Saved for ${clean.date.slice(5).replace('-', '/')}: in Transit from the day before`) : W('已釘選到「交通」', 'Pinned to Transit'));
    if (card) renderCard();
    ctx.refreshTabs?.();
  });
}
