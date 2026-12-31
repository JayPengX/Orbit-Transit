# Orbit Transit: the map

Taiwan's public transport in one app: buses, 台鐵, 高鐵, the metros and
YouBike; trips planned the way a person really travels; navigation that
follows the trip. Signs in with the Orbit Pass, which keeps places, trips and
pins. Live: https://orbit.jaypengx.com/transit/ `FEATURES.md` lists every
feature with its code.

## Rules

Jay's, dated (Taiwan day), newest wins; the family's are in Orbit-Core `docs/RULEBOOK.md`.

**The app.**
- 12-22 The tabs are 地圖, 交通, 查時刻, opening on 地圖 (Jay: "re-organize freely"; 我的 folded into 交通). 交通 is one board: 要去哪裡, the next trip as the hero in its place's colour, places as tiles, the other trips, the pins; what you keep is edited in its sheets (`lib/mine.mjs`: 偏好 beside the title, 行程's 全部, 地點's 編輯, 釘選's 管理). 查時刻's question is its hero (the app's colour); 地圖 has no glow. No 附近 tab. 12-17 地圖's sheet is Orbit's own, not Apple Maps' (Jay): 常用 are solid tiles in each place's colour (its sign, name, how far), never round circles; 建議's first is a solid block in its own colour (what and where, the big number, when, the chips in white).
- 10-22 YouBike is crucial: never plan a trip without bikes as a fallback; make it load reliably instead. 10-30 YouBike shows its own logo everywhere but the map (whose pins keep the bike glyph); 一般, 電輔車 and 空位 are counted apart.
- 10-23 Operators' 停駛 notices are rules: what isn't running comes from their notices (`service.mjs`), never guessed; stopped services are never planned; a notice saying 部分, 減班 or a time of day is shown, never a stop; likely-off is 可能停駛, never 停駛. On a nothing-running day the app still works and says what's stopped.
- 10-27 A trip's legs fit one line (tighten, never wrap); 查時刻 is visual (each train its coloured chip, live 準點/晚, the next train lit), not text. 12-17 No line, dot or bar drawn through a trip anywhere (Jay: "Ugly…"): 查時刻's cards are leave → arrive together on the left, how long on the right, the chips and 準點 under them; 下一班 a wash of the accent, never a ring; 交通's trip card its way in a block of the trip's colour (when to leave big, counting down; when you're there; the chips); 行程's 全部 shows each trip's ways as blocks of the trip's colour side by side (去程/回程, the time big, 家 → 學校), the days a pill in words. On a phone 查時刻's day strip scrolls away with the question (pinned, it hid 現在 | 全部).
- 12-28 (Jay: "ugly", "too much plain space", the 全部/台鐵/高鐵 "sometimes jumps"): 交通's hero is the family's card, not a slab of colour ("不好看是因為大大的色塊"): the place's colour fades in from the top-left corner, as Sports' team heads; its tile in that colour, its rides' chips in their lines' colours as everywhere; when to leave in the card's words, live a small dot in the live colour before 出發. 查時刻's trains are one card of rows with hairlines between, every train one row of three columns as a station's board (later the same day, Jay: "still too much empty space … ignore any previous request"): when it leaves big with when it arrives under it, its trains with how long under them, its state on the right, and the next train's countdown in that place, not a line of its own; the first column one width so the trains line up. Its 全部/台鐵/高鐵 is never taken out of the page by a redraw (`paintPanel`): a control taken out and put back had nowhere to slide from, and one taken out mid-slide landed at its end.
- 11-06 Google's places on the map keep Google's own colours; a tap on one opens it at once. Google's own bus stops stay off (ours have live times). A place's or spot's card shows the YouBike near it, never its bus stops.
- Bus times: TDX's live estimates are right, TDX's timetables between the ends are often wrong, Google's planner's ride time is right (`busLink`, `liveRide`). The islands (金門, 馬祖) stay supported.
- Every real choice is shown, with official names, times and live data first. There is always a recommendation. Taxis never.
- The map opens on where you are and follows you, and never pulls you back once a finger has moved it. Navigation never takes the app over: the tabs stay, it shrinks to a bar. On a wide screen, a phone on its side too, the panel beside it is whole, top to foot. Status bar `default`, as the family.
- Logs hold places: keep them in `captures/` (git-ignored).

**Planning.**
- A plan costs what it costs a person, in minutes: waiting at home counts a third while short, past 15 minutes as lost time; changing onto a train is easy, onto a bus a gamble, bus to bus barely a plan; walking past 5 minutes is slow (5 km/h, one walk reads the same everywhere, by Google's streets); YouBike 10 minutes is nothing, 18 a workout, past 30 each minute counts 4.5×, two short rides beat one long; never race your own train to the next station. 高鐵 is never free; our own trains are costed by distance.
- YouBike is planned by station place, except a trip that starts on the bike: never at a station with no bike now. 12-24 Not asked for (偏好電輔車 off), a 電輔車 from another station than the plain ride's is offered only 5 minutes sooner (`plan.mjs bikeOnly`, `E_WORTH_MS`; Jay: it walked 230 m past bikes at the door). A line's chip is its colour deepened for white words (`deepOf`; 12-24 a bright green read 2:1); a YouBike chip is the bike glyph on its deepened amber (the word logo shrunk to a chip couldn't be read). Compare cards are tight: minutes and leave → arrive on one line, then the chips, then the facts (12-24 "quite some plain space"). A trip with stops is planned whole; one kept YouBike through the stops unless a stop is far or walking it all is sooner.
- Train or bus then a ride over a river (示範溪 in the tests) is listed when 5 minutes sooner (at most one of each, under the recommendations); after a bus it's recommended when nothing else is close. An arrival time nothing reaches: the ways leaving now, the soonest there first (every minute waited counts in full), each saying how late.
- 12-26 A direct bus is ridden to the stop by the place, never left one early to walk further for seconds a timetable's whole minutes made up: on foot counts half again when its stops are chosen (`live.mjs bestStops`, `ON_FOOT`).
- 12-30 How you get to a bus is part of finding it, never put in after (Jay: "These trip planning quirk has bother me for too many time"): our own look for direct buses takes each line's stops as far as you'd walk (900 m) or, YouBike allowed, ride (`BIKE_REACH_M`), and the bus is the first you can be there for that way; the lines only a ride reaches are counted apart, never pushing out one that stops where you are (`live.mjs busLink`, `rideStop`; `tests/bus-by-bike.test.mjs`). A line is never in the list by how near its stop happens to be. No fixed distance decides anything a ride's cost can.
- 12-28 A bus's stops are chosen for the way on from them, not only for a walk (Jay: "make no sense", a recurring one): each plan's last bus is also tried off at the other stops of its own run, and its first bus on at them, the ride timed as a share of the plan's own ride; the walk from there is ridden by YouBike where that's better, and the ranking picks (`lib/alight.mjs`, `tests/other-stops.test.mjs`). Off before a loop and a bike home beats the loop's far stop a little nearer and a bike back.
- 12-28 查時刻's station sheet: 附近 is always the three stations nearest you, one also in 常用 among them (`tab-train.mjs nearStations`; left out for being in 常用, the nearest read as missing, Jay).
- 10-29 偏好電輔車 is a per-trip choice on the plans card (of stations about as near, the one with 電輔車, ridden at their pace); 11-04 also a setting in 交通's 偏好, off by default (on, every trip starts with it and station cards count 電輔車 first).
- 11-03 Buses run early or late, trains on time: at a bus stop 5 minutes before its timetable time, 2 before a bus seen live; trains as timed; ranking unchanged, only the leave time. A bus TDX sees arriving is that timetable run: once it's gone before you can be there, the next run you can make; never 快一點 when hurrying can't make it (趕不上了).
- 11-03 Trains go beyond TPASS: inside a TPASS area the list and planner keep to the pass's trains, but any 台鐵 or 高鐵 train can be the one you hold a ticket for (指定車次, or 用這班規劃路線 from 查時刻); 查時刻 has 全部班次.
- 11-04 A train you pick is the train you take: a later departure chosen is never switched to a sooner one by itself; a plan you didn't pick still moves to a sooner train still to come (10-28). 11-13: found on another train than planned, the picks after it no longer hold (a ticket's train does): the changes after it move to the ones that train makes. 11-20: on a train sooner than planned that ends short of your stop (9925 to 青嵐 for 9931 to 白鷺), you're on it, changing where it ends (`trainNow` `cut`, `cutRide`); one on to your stop always wins.
- 12-29 One city's feed slow or down never holds, or takes away, another's live times: what it kept back comes as a round of its own, at the end of the list (`planner.mjs` `round`, `steady.mjs` `lastRound`, `live.mjs busLink`; Jay: a direct bus missing, then there on the same search again).
- 11-06 追公車 (a YouBike to a stop further along a bus's way) is offered only when clearly sooner (8+ minutes, more for a long ride), with real room at the stop (4+ minutes), never on a stopped feed; once shown, the near or further stop keeps showing until the other is 10 minutes sooner. Planning only: never while navigating or replanning under way. (Replaced 11-03's 3 minutes.)
- 11-06 Trip results never change under the person: the plans card and 交通's trips show the whole plan once (the skeleton or a trip's last ways until then); after that a way keeps its place and labels and only its times update; a way found later joins quietly at the end (`lib/steady.mjs`).
- 12-21 Speed: the proxy's TDX share spent (`TDX_BUSY`) is never asked again (`api.mjs get`; each retry held a trip 1.5 s); 台鐵's and the buses' notices are read side by side. Time a change with `scripts/timing.mjs --warm`.
- 12-15 No 下雨改搭車 (Jay: removed): rain never changes how plans rank, and no leg is marked wet; the weather is Weather's.

**Navigation.**
- 12-29 (Jay: "the top part look a bit ugly", 看車 "kind of suck") The top card says each thing once: the title that the bus is coming in, the line how far, one row when. 看車 is a switch, not one look: on, the map keeps the bus, the road it comes by and your stop in view at each beat, by itself once the bus is within 1.2 km. A line of stops joined (`thru`) only stands in for a bus's road and never keeps it from being asked for. 進站了 only with the bus really there: never nearer than as the crow flies (`busGap`).
- 12-30 The two cards are tight (Jay: "a bit too many space", "looked a bit off"). Waiting for a bus or train: its time big, then in words where it is (`comingText`: how many stops, the one just passed), no line of stops drawn, never two ways of saying it's coming. The foot: every button on one quiet fill, 結束 its word red; the steps' row only while a step is ahead, the chip you're on counting what's left. A walk's or ride's metres and minutes are both by its road (`wayLeft`). Google's name and the map's credit stand whole above the foot. (`tests/nav-cards.test.mjs`)
- 12-30 A change under way shows at the tap (Jay: "It takes seconds to update to walk only"): what it needs is asked while 調整行程 is open (the streets of a walk in place of a YouBike), and the cards are drawn again the moment a road is in, never at the next fix.
- 10-22 One standard table (leg type × phase × auto/user view) in one function (`navLook`); change the table, never add one-off rules.
- 10-22 On a ride: frame the remaining ride only, no zoom-follow on a bus or train; your own YouBike station icon-only (counts when zoomed in); no nearby stations or parking badges; boarding and start marks; a ring near your stop (12-26, below); no swipe-down minimize. Looking ahead on a ride keeps following it and returns with a buzz when your stop is next.
- 12-26 A bus is never counted down to the second: its estimates are whole minutes, and a city's 即將進站 has no time in it (written as 60 s). Whole minutes; from a minute on, how far its GPS has it (`navlive.mjs busGap`, `nav.mjs busBig`); 進站了 only with the bus at the stop or the city's 進站中 (`busComing`). Trains keep their m:ss.
- 12-26 按下車鈴 on the lock screen: once a ride, when your own bus (by its plate) is really a stop or two away by its live times, never at a time set ahead (`nav.mjs navNotices`; the Worker's `push.js offCheck`, looked at each minute); the clock only with no live word of it.
- 12-26 A trip over while the phone was away ends by itself at the next look, before anything finds you on it again (`nav.mjs tripOver`): there (within 300 m, 10 minutes past its end), or gone on elsewhere (30; 10 when it ends on the ride itself). A late bus still ridden or waited for goes on. Other devices drop it 45 minutes past its end.
- 10-29 換附近的站 is asked only when a station runs low (2 or fewer bikes or docks; no 電輔車 for an e-bike ride); otherwise the count is a quiet tap, and it takes the station the planner would, never the nearest to the old one (11-09).
- 11-06 When something goes wrong under way, one card, any mode (`lib/trouble.mjs`): missed or late → 下一班 and 最快, each with when you're there; no bike or dock nearby → 最快; on the wrong ride (GPS) → 從這裡重新規劃. Steps move only by GPS.
- 11-07 A trip with stops is one coherent trip while navigating: the chips run to the last place, each step after a stop a tap to look at it; the bottom bar's time is the next stop's arrival (replaced 11-03's end time); riding a YouBike to a stop it asks 停著 or 還車 with which is sooner; with the free half hour, 附近換車 from 25 minutes on a bike.
- 11-19 停著 or 還車 at a stop is never final: once settled (answered, or kept as planned) it stays said with the other a tap (a full dock, a mind changed; `parkAsk` `chosen`). Arrived at a stop, the trip goes on in one go: the next stretch as planned (`nextStretch`); 11-29 stayed past its first ride, the same way with that ride the first departure still made (`navCatchUp`), never planned anew; only a changed bike or an older app's plan is planned again, with no card; never out to the plans card and back in.
- 12-29 Changing a trip under way never risks it: 調整 on the bottom card opens one sheet (the other ways ahead first, walking for a YouBike too, then the tools as tiles); 編輯行程 and 改下車站 look first and say the new arrival, 改成這樣 puts it in, a failed look leaves the trip as it was, and every change has 復原 (`nav-edit.mjs`).
- 12-29 The stretch after a stop is ready before you're there (`laterFill`): arriving goes straight on to it, no look at the stop unless none could be found on the way.
- 12-29 A way opened on 路線 is one block in its main ride's colour, deepened clean and never brown (`ui.mjs wayStyle`); a colour too light for white words gets a plain card. Its steps are rows on one plain card.
- 12-21 Nothing over the map is see-through (navigation's cards, the shrunk bar: solid); shrunk on 地圖, the bar sits on a strip of the sheet's colour and the sheet ends above it; a step behind you is a tick, never faded out. Not plain (Jay: "the ugly come from too plain"): 比較路線's first way, and a way opened, is a solid block in its main ride's colour deepened in its own hue for white words (the kit's heroColors, `ui.mjs deepOf`; 12-24: amber went olive-brown), white chips on it (as 建議's); the other ways a light tint of their colour with dark words (every card a block was "hard to read"); no bar of its length;  the shrunk bar a block in the colour of what you're on or walking to.
- Every screen: on a wide screen the map's sheet is a panel at the map's left (pinned whole); 交通 is the kit's board (the next trip and 地點, 行程, 釘選: `renderBoard`); 查時刻 keeps its question beside the trains (`transit.css` §11). A bus route, a place or a metro station opens beside the list there (`OWN_PAGE`, `lib/ui.mjs`), over the map as a sheet.
- 12-29 Opened again, a trip goes on at the step it was at, whatever the clock says; only a fix moves it on, never onto a YouBike by the clock. A bus whose own road isn't known is never judged off its way by the line between its stops (`awayM`).

## How it works

- **地圖:** YouBike stations (live counts read by the phone from YouBike's own `parkingInfo`; the proxy's TDX counts if it fails; `bike.mjs`), every bus stop with live times (stations from weekly 0.05° tiles in R2, `packs.mjs stationRows`), train and metro stations, search (`uniqueResults`), pins, a trip planned from anywhere. The map is Google under the month's cap, else NLSC (`map.mjs`).
- **交通** (`lib/board.mjs`): trips as cards with when to leave (`tripWhy`, `lastGuess` for an instant first paint, `tripLate`), 其他班次 (`otherWays`), pins; 建議 (`lib/suggest.mjs`, learning on the kit's `feedback.mjs` as `fb:transit`; `node scripts/backtest-usual.mjs --against <ref>`).
- **查時刻:** 台鐵/高鐵 station to station (`trainNow`, `traDelays`), 查車次, line maps (`linemap.mjs`), bus routes and stop timetables (`findRoutes`, `stopTable`), 捷運 as metro maps (`metromap.mjs`, worked out by `scripts/metro-maps.mjs` into `metro-drawings.mjs`; `metro-ui.mjs`).
- **Planning** (`lib/planner.mjs`): Google's and TDX's planners side by side with our own 台鐵/高鐵 router (`rail.mjs`, Connection Scan) and metro router (`trainThenMetro`); walks (`walkPlan`, Google, else OpenStreetMap; each the shorter of the two, Google's shown as it comes and OpenStreetMap's given `OSM_GRACE_MS` more, a shorter one later kept for next time, `api.mjs askWalks`); buses re-timed by TDX's live estimates (`adjustPlan`, `live.mjs seenAt`, `nextCatchable`, `boardEarly`); a stale feed (`ETA_STALE` 4 min, `ETA_GHOST` 15) never shown as live; lagging buses re-counted from GPS (`lib/busgps.mjs gpsFix`); YouBike stations by street walks and road rides (`api.mjs bikeRides`); fares (`raildata.mjs planFare`, `tpass.mjs`); 追公車 (`lib/chase.mjs`); 指定車次 (`lib/ticket.mjs`); on board (`lib/aboard.mjs`: the train navigation has you on). The first plans wait at most 1.5 s (`FIRST_WAIT`) on the buses' live times and 0.4 s on their notices (`NOTICE_WAIT`); the trains 0.4 s on 台鐵's notices, then go on the ones last read on the phone (`service.mjs traNoticesSoon`; the second round checks the fresh ones), and on the day's timetable kept on the phone, read again behind (`raildata.mjs rawTrips`; tomorrow's read from the afternoon, `warmRail`); the second round's own looks (the direct buses, `busLink`; the buses to the stations, `busToRail`) start with the first, and the whole plan is shown at most 3 s after the first (`steady.mjs SETTLE_MS`). Bus times near 新竹 (新竹市, 新竹縣, 公路客運) are asked 30 stops an ask (`near.mjs chunkOf`: the Worker reads 30 from 新竹's site at once, the rest after); a lagging bus's GPS mend waits 1.5 s (`bus.mjs MEND_WAIT`); YouBike near a point reads only the circles that reach it (`bike.mjs cityBikesNear`). A saved trip's ways are kept and re-timed live. A bus estimate that waited its whole 8 s isn't asked again at once (`api.mjs` `once`), and with 桃園's (臺中's, 臺南's, 高雄's) own rows in hand the Worker's for the rest are waited for 3 s (`REST_WAIT`).
- **Ranking** (`plan.mjs rank`): fold the ways a person wouldn't take, then order by door-to-door minutes plus a small table of bother (`scoreParts`).
- **Navigation** (`nav.mjs`, `navlive.mjs`): the whole trip on the map, steps moving by GPS (`rideAlong`, `rideOn`, `offPlan`, `fixAt`), 台鐵 delays from 台鐵's own boards through the Worker (`traTrain`, `traLive`), `pickedPlan`, `pastHurry`, the 出狀況 card, stops (`stopShort`, `peek`, `parkAsk`, `PLAN_V`), 調整行程's other ways (the plans it was picked from that share its start kept as `branches`; `branch.mjs`, `navBranch`), its edits (`nav-edit.mjs`), resumes after the app is swiped away. Replays: `node scripts/replay-nav.mjs <log.json>`; `tests/nav-replay.test.mjs` replays `tests/fixtures/trips/`. 台鐵's track is OpenStreetMap's (`public/rail-tra.json`, `scripts/rail-osm.mjs`, ODbL credited in README).
- **Timers and alerts:** the YouBike rental timer (`rental.mjs`, `splitRide`); 到站提醒 (`alerts.mjs`, checked by the Worker every 2 minutes).
- **Data:** live TDX through `/transit/tdx`, cached on the Worker; buses due through `/transit/eta`: 新竹, 臺北, 新北 from the cities' own sites (Orbit-Core `transit-free.js`); 臺中, 桃園, 臺南 read by the phone from the cities' bus sites (`ebbus.mjs`, kit `ebus-read.mjs`), 高雄 by the phone from its ibus site (`khbus.mjs`), the Worker's as fallback; routes asked together, once a beat at most, `had=` saying the copy's age (`tests/bus-asks.test.mjs`, `bus-quiet.test.mjs`). Bus routes, timetables and shapes: weekly packs in R2 built from TDX's free GTFS (Orbit-Core `tools/gtfs-buses.mjs`, `builders/ntpc.js`), read with the kit's `packJson` (`packs.mjs`, `shapes.mjs`). Metros' maps, timetables and live boards, 高鐵's days and rail stations: the Worker's copies (`transit-free.js`). What's near a point is worked out on the phone (`near.mjs`). Notices: TDX's and, for 臺中 and 高雄, the cities' own (`ebnotice.mjs`). The family: Weather's rain.
- **Saved:** on the Pass (`store.mjs`, `t1:`, up to 200,000 characters): groups, pins, trips, preferences (taken back after another place had Transit: read and the newer kept before any write, `app.mjs takeBack`); on the phone `ot.trips.v2`, `ot.trips.last.v1`, `ot.nav.v1`. **Under way** (`lib/underway.mjs`, RULEBOOK 11-13 one account, many places): the trip being navigated, the YouBike rental and the bus alerts also go to the Pass's shelf (the kit's `putNow`) from the place that runs Transit, and the place that takes it over goes on with the newer of each (`fromPass`; the map's `navFromPass` puts its own ride down and takes that one up where it is). An opening's changes wait till the Pass is heard: a ride kept on the phone never wins over an end made elsewhere since. **Offline:** covered (`onlineOnly`); never old bus times.

## Files (`public/`)

| File | What |
| --- | --- |
| `app.mjs` | The frame: Pass, tabs, location. 查時刻 (`lib/tab-times.mjs` with its train and metro tabs) is read when first opened and once the opening's tab is up, never imported by the opening's code (`tests/first-code.test.mjs`) |
| `../ask.mjs` | What an AI app is told (the door's `mcp/transit.js` asks it by name): the screens' own readers, said in words; public answers only, deployed as `orbit-ask-transit` (Core's `deploy/cf-ask.mjs`). A new feature gets its answer there too |
| `lib/results.mjs` | A place search's rows: the place before its parts and shops, each place once |
| `lib/api.mjs` | The proxy: TDX, places, plans, walks; caches |
| `lib/book.mjs` | 高鐵訂票 and 台鐵訂票 (11-26): a ride's booking, filled in (Core `/transit/book`, TDX 訂票導訂, `sys`; 台鐵's to railway.gov.tw's applink, its 台鐵e訂通 app): a small sheet with the T Express app's link first (ets.thsrc.com.tw, its universal link, tapped for real so iOS can open the app) and 高鐵's website beside it (the Pass's way for links: quick view or Safari); each railway's buttons hidden until confirmed on each opening (`checkBooking`, the proxy's `?check=1`, 12-15) |
| `lib/planner.mjs`, `plan.mjs`, `live.mjs` | Planning; YouBike ideas, score and ranking; live re-timing, the direct buses on foot or by YouBike (`busLink`) |
| `lib/alight.mjs` | A bus off (or on) at another stop of its run when the way on from it is better (`otherStops`) |
| `lib/chase.mjs` | 追公車: a bus caught further along its way by YouBike |
| `lib/rail.mjs`, `metro*.mjs` | The train router; metro router, boards, maps |
| `lib/linemap.mjs`, `tra-map.mjs` | The station picker's line map: each line winding across its card (`rowLength`, `mapCols`), 新竹市/嘉義市 one area with their 縣 (`areaOf`, `areaParts` joins the lines), a 高鐵 station within 900 m of a 台鐵 one a tap on that stop (rerun `node scripts/tra-map.mjs` when 台鐵 opens a station) |
| `lib/khbus.mjs` | 高雄's buses from the city's own site, read by the phone (the Worker's if it can't) |
| `lib/ebbus.mjs` | 臺中's, 桃園's and 臺南's buses from the cities' own sites, read by the phone with the kit's reader (the Worker's if it can't) |
| `lib/bus.mjs`, `bus-ui.mjs`, `busgps.mjs` | Routes, stops, arrivals; the route strip; a route's sheet (its stops with the buses on the line: a bus a green dot a size up from a stop's, 進站中 / 即將進站 at the list's own size in the live green, never a red pill); a lagging bus placed by its GPS |
| `lib/testing.mjs` | Transit's switches in the kit's 測試工具 (Pass › 7 taps on 一般; shown or read only, never saved or sent): `busNow` (now/due/soon/stale/off, `bus.mjs etaOf`), `tdx` (fail/busy/copy, `api.mjs ask`), `traLate` (`raildata.mjs`), `bikes` (empty/full/low/paused, `bike.mjs mergeBikes`), `dayOff` (`util.mjs holidayOn`), 導航：已抵達 (`nav.mjs navArriveNow`), 模擬行程 (the trip under way played on rough GPS from 1 minute before it leaves, `simWay` late/miss/over/early/wrong/stray, `simGps` city/background/train, `simRate` 4×/10×: `lib/tripsim.mjs` handed to the kit's `playTrip`); the kit's clock and place work through `Date` and the page's geolocation |
| `lib/mine.mjs` | 交通's sheets of what you keep: 偏好 (TPASS, the ways of moving, YouBike, the maps app), 行程 (every trip, `tripCardHtml`), 地點 (order by grips, edit), 釘選 (bus stop groups, trains) |
| `lib/tab-go.mjs` `tripLeaves` | 通勤小幫手 (the AI plan): each saved trip's 「10 分鐘後出發」 notice, sent by the Worker with the alerts (`setTripPush`): a weekly trip's next days within a week (its way out; holidays skipped by `tripNow`), a one-time trip's day; when to leave from a way kept for that same time out, else its time out (by an arrival time: the kept way's length before it, else an hour). No bus check: no TDX read for it |
| `lib/slow.mjs` | 這班為什麼慢 (code, under the Orbit AI mark): a pinned 台鐵 train's 晚 N 分 on 交通 is a tap (`data-slow`, tab-go.mjs `openSlow`): where it is now (`traTrain`), when it reaches your station at this delay, and 台鐵's alerts on its way today (`traAlertsNow`, `alertsOn`: a station of its own in the alert's scope, or the whole network's), drawn by the kit's `aiAnswer` (`slowSpec`); never a cause no notice gives |
| `lib/fare.mjs` | A bus ride's fare, stop to stop (a route sheet's 票價): TDX's RouteFare a route at a time, kept a week; 段次 with its buffer zones, stop to stop (公路客運), stages; free buses |
| `lib/board.mjs`, `board.css` | 交通's board: `boardRow` (a row of the one shape), `whenHtml` (the time at its end) |
| `lib/near.mjs`, `packs.mjs`, `shapes.mjs` | R2 data: what's near, bus packs, shapes |
| `lib/bike.mjs`, `rental.mjs`, `rivers.mjs`, `tpass.mjs` | YouBike; the rental timer; bridges; TPASS |
| `lib/nav.mjs`, `navlive.mjs`, `trouble.mjs`, `buzz.mjs`, `alerts.mjs` | Navigation; 出狀況 (missed, late, no bikes, wrong ride); the buzz; bus alerts |
| `lib/navlive.mjs` `pickBus` | The bus you're waiting for, from the route's GPS (bus.mjs `routeGps`), drawn by tab-map `drawBus` while navigating, with the road it has left; 看車 (`seeing`, `nav.mjs busView`) keeps it and your stop in view |
| `lib/aboard.mjs` | On a train navigation has you on: the trip from its stops ahead (never guessed from the fixes, 11-24); how you're moving (`motion`, the paces) for navigation and the beam |
| `lib/ticket.mjs` | 指定車次: a train by its number, where to get on and off, found again for the planner |
| `lib/service.mjs`, `ebnotice.mjs` | What isn't running: operators' notices (台鐵, 高鐵, metros, buses) as rules; 臺中's and 高雄's bus notices read by the phone |
| `lib/compass.mjs` | Which way the phone faces, for the soft beam on your dot (`.ot-beam`): the compass (an iPhone asks only from a tap on your own dot, once a launch, never after a no; never on opening or 我的位置), else the GPS's heading when moving; none known, or riding a bus or train (`navNow().aboard`, or a bus's or train's pace), no beam |
| `tripCard` (tab-go) | 交通: a trip's card, its own icon (`look.mjs tripTile`: the place it ends at, else its name; never a bus's badge), its way as one line, the next two ways in three hours; a tap on a way shows it on the map ready to go |
| `trimEnds` (tab-map) | A walk's or YouBike ride's line cut where it stops coming nearer its end (no detour past a station and back) |
| `declutter` (tab-map) | A trip's marks never in a heap: by the map's zoom the end, start, boarding and YouBike marks win their spot in that order, one covering a more important one waits for a closer zoom, your stop's name drops where it would run over one (`tests/declutter.test.mjs`) |
| `lib/tab-*.mjs`, `map.mjs` | Each tab; Google or Leaflet+NLSC behind one interface; `mapStyles` Google's look |
| `lib/store.mjs` | The Pass's data |

## Run and test

```bash
npm test
```

```bash
node ../Orbit-Core/tools/preview.mjs transit --live --width 375
```

- Trips on rough GPS: `lib/tripsim.mjs` makes where a person really was
  (`truthPath`: as planned, late, missed, stayed on, off early, the wrong
  ride, walked away) and what a phone says of it (`gpsFeed`, profiles
  phone/city/background/train: noise, jumps that still say ±20 m, cell
  fixes, silences of minutes with the old fix handed over after, tunnels);
  `tests/gps-run.mjs` navigates one and judges it against the truth;
  `node --import ./.kit/no-net.mjs scripts/gps-sweep.mjs [--seeds 6]
  [--reopen s]` runs every trip × situation × profile (0 wrong of 840,
  2026-11-12); `tests/nav-gps.test.mjs` keeps the ones that went wrong right.
- `npm test` includes navigation driven fix by fix (`tests/nav-drive.test.mjs`).
- `scripts/replay.mjs` re-runs a 除錯紀錄 (`--why` shows the score).
- Dev tools read the proxy through `scripts/dev-fetch.mjs`:
  each address once in 5 minutes for every tool run (Orbit-Core's
  `tools/live-keep.mjs`; `ORBIT_LIVE_KEEP=off` asks each time), so
  `--against`'s two runs see the same buses. `timing.mjs` and
  `bus-rhythm.mjs` time the live answers: they ask every time.
- `node scripts/timing.mjs <from> <to> --warm` times a plan and counts its
  Worker asks by kind, on a new phone and then the same phone again
  (`scripts/phone.mjs` keeps its storage): run it before and after a change
  to what a plan reads.

A push to `main` tests, stamps versions and deploys to Cloudflare.

## If you change…

| This | Also check |
| --- | --- |
| The score or ranking | `replay.mjs` |
| A TDX path | Orbit-Core's `TDX_RULES` and cache times, the `bus` push check, `scripts/timing.mjs --warm` (asks before and after) |
| Pack formats | Orbit-Core's `builders/buses.js` |
| Navigation steps | `ot.nav.v1` resuming, lock-screen notices (`kind: nav`) |

## Adaptive preview

Align arrival times on route choices. When every visible option departs now, use the existing departure control once. Keep individual scheduled departures, ordering and pins.

An expanded route keeps the map summary, departure choices, and navigation and pin buttons as separate keyboard controls.

Adaptive comparison can order alternatives by earliest arrival or least walking. Pinned alternatives keep priority. The duration bars use the same scale for the routes shown.
