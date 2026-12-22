import test from 'node:test';
import assert from 'node:assert/strict';
import { joinedPath } from '../public/lib/util.mjs';

// feedback, at 楓林: the YouBike ride's line began on the road, apart from the dock and the walk to it.
test("a stretch's line starts where the one before it ended and reaches its own stop", () => {
  const dock = { lat: 23.4914, lon: 120.8600 };
  const road = [[23.4913, 120.8597], [23.4910, 120.8590]];
  const out = joinedPath(road, { from: dock, to: { lat: 23.4909, lon: 120.8589 } }, [23.4914, 120.8600]);
  assert.deepEqual(out[0], [23.4914, 120.8600]);
  assert.deepEqual(out.at(-1), [23.4909, 120.8589]);
  // (A real gap, a kilometre: left as it is.)
  assert.deepEqual(joinedPath(road, { from: { lat: 23.48, lon: 120.86 } }, [23.48, 120.86])[0], road[0]);
});
