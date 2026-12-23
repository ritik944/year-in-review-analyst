import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendar, heatLevel, niceTicks, stackSegments, spendDomain } from '../../public/js/chartModel.js';

test('calendar: every day of the year, in Monday-first week columns', () => {
  const { days, weeks, months } = calendar('2026');
  assert.equal(days.length, 365);
  assert.deepEqual(days[0], { date: '2026-01-01', week: 0, weekday: 3 }); // a Thursday
  assert.deepEqual(days[4], { date: '2026-01-05', week: 1, weekday: 0 });
  assert.equal(weeks, 53);
  assert.deepEqual(months[1], { month: '2026-02', week: 4 });
  assert.equal(calendar('2028').days.length, 366);
});

test('heat levels are 0, 1, 2, 3 and 4 or more', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 40].map(heatLevel), [0, 1, 2, 3, 4, 4]);
});

test('ticks are round numbers that cover the data, including refunds below zero', () => {
  assert.deepEqual(niceTicks(0, 47), [0, 20, 40, 60]);
  assert.deepEqual(niceTicks(0, 0), [0, 1]);
  assert.deepEqual(niceTicks(-20, 70), [-50, 0, 50, 100]);
});

test('stack segments go up from zero for spend and down for refunds', () => {
  const domain = { min: -50, max: 50 };
  assert.deepEqual(stackSegments([25, -10, 0, 25], domain), [
    { series: 0, value: 25, bottom: 50, height: 25 },
    { series: 1, value: -10, bottom: 40, height: 10 },
    { series: 3, value: 25, bottom: 75, height: 25 },
  ]);
  assert.deepEqual(spendDomain([{ values: [30, -5] }, { values: [10, 45] }]), [-5, 55]);
});
