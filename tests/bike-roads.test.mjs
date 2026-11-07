import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bikeTrip, useStreetWalks, useStreetRides } from '../public/lib/plan.mjs';

// feedback, from 示範麵店 on 星河's 示範街 home to 示範公園: told to return
// the bike at 示範體育場 ("it should pick 示範國中 cause that's more
// intuitive"). Google's walks had stopped answering (its matrix, 403), so the
// walk from 示範國中 was OpenStreetMap's 460 m round the school, not Google's
// 267 by the lane; and the rides were the straight line, 示範公園 counted as
// walked back twice. Real numbers (2026-11-07): the rides from 示範二公園
// by OpenStreetMap's bike router, the walks Google's and OpenStreetMap's.
const P = (name, lat, lon) => ({ name, lat, lon });
const from = P('示範麵店', 23.4665, 120.8915);
const home = P('示範公園', 23.48386, 120.8829);
const st = (uid, name, lat, lon) => ({ uid, name, lat, lon, kind: 'yb2', bikes: 5, ebike: 3, ret: 10, ok: true });
const dock = st('w', '示範二公園', 23.46769, 120.89037);
const school = st('c', '示範國中', 23.48128, 120.88403);
const stadium = st('t', '示範體育場', 23.48087, 120.88141);
const park = st('g', '示範公園', 23.48386, 120.8829);
const bikes = [dock, school, stadium, park];
const key = (a, b) => `${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
// The streets' walks from the door (Google's or OpenStreetMap's, the shorter) and the rides from the dock.
const osm = [[key(home, school), 460], [key(home, stadium), 385], [key(home, park), 250], [key(from, dock), 252]];
let walks = new Map(osm);
const rides = new Map([[key(dock, school), 2167], [key(dock, stadium), 2258], [key(dock, park), 2624], [key(dock, home), 2357]]);
const walkOf = (a, b) => walks.get(key(a, b)) ?? walks.get(key(b, a)) ?? null;
const t = Date.UTC(2026, 10, 7, 4, 0);

test('Google’s walk by the lane and the rides by the roads: back at 示範國中, by the door', () => {
  walks = new Map([...osm, [key(home, school), 267]]);
  useStreetWalks(walkOf);
  useStreetRides((a, b) => rides.get(key(a, b)) ?? null);
  try {
    const legs = bikeTrip(from, home, bikes, t);
    const ride = legs.find(l => l.mode === 'bike');
    assert.equal(ride.from.name, '示範二公園');
    assert.equal(ride.to.name, '示範國中');
    // (The ride's length the roads', not the straight line and a quarter.)
    assert.equal(ride.dist, 2167);
    assert.equal(legs.at(-1).dist, 267);
  } finally {
    useStreetWalks(() => null);
    useStreetRides(() => null);
  }
});

test('OpenStreetMap’s walks alone (round the school): by the roads 示範公園, the shorter walk, never 示範體育場 on the straight line', () => {
  walks = new Map(osm);
  useStreetWalks(walkOf);
  useStreetRides((a, b) => rides.get(key(a, b)) ?? null);
  try {
    assert.equal(bikeTrip(from, home, bikes, t).find(l => l.mode === 'bike').to.name, '示範公園');
  } finally {
    useStreetWalks(() => null);
    useStreetRides(() => null);
  }
});
