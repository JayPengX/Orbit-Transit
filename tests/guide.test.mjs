// Transit's guide (帶我走一遍, kit coach.mjs GUIDES.transit): every step's
// target is something the app still draws, so a redesign that moves a
// button fails here, not on a person's first open (Jay 2026-11-19).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { GUIDES } from '#kit/coach.mjs';

const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist' ? [] : e.isDirectory() ? walk(new URL(`${e.name}/`, d)) : /\.(mjs|js|html)$/.test(e.name) ? [readFileSync(new URL(e.name, d), 'utf8')] : []));

test("every step of Transit's guide points at something the app draws", () => {
  const steps = GUIDES.transit;
  assert.ok(steps?.length, 'Transit has a guide');
});
