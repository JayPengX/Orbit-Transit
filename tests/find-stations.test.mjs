import test from 'node:test';
import assert from 'node:assert/strict';
import { findStations, bigFirst } from '../public/lib/rail.mjs';

const st = (name, en, cls, sys = 'tra') => ({ key: `${sys}:${name}`, sys, id: name, name, en, cls });
const list = [st('青嵐', 'Qinglan', '3'), st('星河', 'Xinghe', '1'), st('月港', 'Hsinchu', '1'), st('北月港', 'North Yuegang', '3'), st('竹南', 'Zhunan', '1'), st('月港', 'Hsinchu', '0', 'hsr'), st('臺北', 'Taipei', '0')];

test('a character or two finds the station: names starting with it first, the big stations first', () => {
  assert.deepEqual(findStations(list, '竹').map(s => s.name), ['星河', '竹南', '青嵐', '月港', '月港', '北月港']);
  assert.deepEqual(findStations(list, '星河站').map(s => s.name), ['星河']);
  // 台 or 臺, either.
  assert.deepEqual(findStations(list, '台北').map(s => s.name), ['臺北']);
  // English too.
  assert.deepEqual(findStations(list, 'zhub').map(s => s.name), ['星河']);
  assert.deepEqual(findStations(list, 'hsinchu').map(s => s.key), ['hsr:月港', 'tra:月港', 'tra:北月港']);
  assert.deepEqual(findStations(list, '  '), []);
});

test("a county's stations: the big ones first, the rest in their order", () => {
  assert.deepEqual(bigFirst([st('青嵐', '', '3'), st('星河', '', '1'), st('石泉', '', '4'), st('楓林', '', '2')]).map(s => s.name), ['星河', '楓林', '青嵐', '石泉']);
});
