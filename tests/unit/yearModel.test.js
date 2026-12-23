import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYear } from '../../public/js/yearModel.js';

const coverage = Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, '0')}`, items: i, thin: i < 2 }));
const event = (id, date) => ({ id, date, title: id, kind: 'high', evidenceIds: [] });

test('buildYear makes 12 rows from coverage and never invents a level', () => {
  const year = buildYear([{ month: '2025-03', level: 'drained', reason: 'r', evidenceIds: ['S1-L1'] }], coverage, [
    event('E2', '2025-03-20'),
    event('E1', '2025-03-02'),
    event('E3', '2024-12-30'),
  ]);
  assert.equal(year.year, '2025');
  assert.equal(year.months.length, 12);
  assert.deepEqual(year.months.map((m) => m.level).filter(Boolean), ['drained']);
  assert.deepEqual(
    year.months[2].events.map((e) => e.id),
    ['E1', 'E2'],
  );
  assert.equal(year.months[0].thin, false, 'no entries is "no data", not "thin data"');
  assert.equal(year.months[1].thin, true);
  assert.equal(year.months[4].items, 4);
  assert.deepEqual(
    year.outside.map((e) => e.id),
    ['E3'],
  );
  assert.deepEqual(
    year.events.map((e) => e.id),
    ['E3', 'E1', 'E2'],
  );
});

test('buildYear falls back to the most common year and keeps energy rows from other years', () => {
  const year = buildYear(
    [
      { month: '2024-11', level: 'neutral', reason: '' },
      { month: '2025-01', level: 'energized', reason: '' },
    ],
    [],
    [event('E1', '2025-05-01')],
  );
  assert.equal(year.year, '2025');
  assert.equal(year.months[0].items, null);
  assert.deepEqual(
    year.otherMonths.map((m) => m.month),
    ['2024-11'],
  );
});
