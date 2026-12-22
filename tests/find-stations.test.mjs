import test from 'node:test';
import assert from 'node:assert/strict';
import { findStations } from '../public/lib/rail.mjs';

const st = (name, en, cls, sys = 'tra') => ({ key: `${sys}:${name}`, sys, id: name, name, en, cls });
const list = [st('月湖', 'Yuehu', '3'), st('月灣', 'Yuewan', '1'), st('新月', 'Xinyue', '1'), st('北新月', 'North Xinyue', '3'), st('月南', 'Yuenan', '1'), st('新月', 'Xinyue', '0', 'hsr'), st('臺北', 'Taipei', '0')];

test('a character or two finds the station: names starting with it first, the big stations first', () => {
  assert.deepEqual(findStations(list, '月').map(s => s.name), ['月灣', '月南', '月湖', '新月', '新月', '北新月']);
  assert.deepEqual(findStations(list, '月灣站').map(s => s.name), ['月灣']);
  // 台 or 臺, either.
  assert.deepEqual(findStations(list, '台北').map(s => s.name), ['臺北']);
  // English too.
  assert.deepEqual(findStations(list, 'yuew').map(s => s.name), ['月灣']);
  assert.deepEqual(findStations(list, 'xinyue').map(s => s.key), ['hsr:新月', 'tra:新月', 'tra:北新月']);
  assert.deepEqual(findStations(list, '  '), []);
});
