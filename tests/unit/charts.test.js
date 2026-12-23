import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCharts } from '../../src/charts.js';
import { runTask } from '../../src/tasks.js';
import { generate } from '../../src/llm/fake.js';

let line = 0;
const item = (date, extra = {}) => ({
  id: `S1-L${++line}`,
  sourceId: 'S1',
  date,
  month: date ? date.slice(0, 7) : null,
  text: `entry ${line}`,
  ...extra,
});
const spendRow = (spend, month) => spend.months.find((m) => m.month === month);

test('days: only days with entries, main year only, at most 5 entries of at most 120 characters', () => {
  const items = [...Array.from({ length: 7 }, () => item('2026-03-12', { text: 'x'.repeat(300) })), item('2026-01-02'), item('2025-12-31')];
  const { days, activity } = buildCharts(items, '2026');
  assert.deepEqual(
    days.map((d) => [d.date, d.count, d.entries.length]),
    [
      ['2026-01-02', 1, 1],
      ['2026-03-12', 7, 5],
    ],
  );
  assert.equal(days[1].entries[0].text.length, 120);
  assert.equal(activity.total, 8);
  assert.deepEqual(activity.busiest, { date: '2026-03-12', count: 7 });
});

test('days skip continuation parts, and count entries without an exact day', () => {
  const items = [
    item('2026-03-01'),
    item('2026-03-01', { cont: true }),
    item(null, { month: '2026-04' }),
    item(null, { month: '2026-04', cont: true }),
    item(null),
    item(null, { month: '2025-04' }),
    item('2026-02-31'), // not a real day
  ];
  const { activity } = buildCharts(items, '2026');
  assert.equal(activity.total, 1);
  assert.equal(activity.noDay, 3);
});

test('load: meeting hours per month, with total and peak; null peak without hours', () => {
  const { load } = buildCharts(
    [item('2026-02-03', { hours: 1.5 }), item('2026-02-04', { hours: 2.25 }), item('2025-02-04', { hours: 9 })],
    '2026',
  );
  assert.equal(load.months.length, 12);
  assert.equal(load.months[1].hours, 3.75);
  assert.equal(load.total, 3.75);
  assert.deepEqual(load.peak, { month: '2026-02', hours: 3.75 });
  assert.equal(buildCharts([item('2026-02-03')], '2026').load.peak, null);
});

test('spend: top 5 categories of the year plus Other; uncategorized stays separate', () => {
  const cats = ['rent', 'food', 'travel', 'health', 'books', 'games', 'gifts'];
  const items = cats.map((category, i) => item('2026-01-05', { amount: 700 - i * 100, category }));
  items.push(item('2026-02-05', { amount: 40 }), item('2026-02-06', { amount: 10, category: 'Food' }));
  const { spend } = buildCharts(items, '2026');
  assert.deepEqual(
    spend.series.map((s) => [s.kind, s.name, s.total]),
    [
      ['category', 'rent', 700],
      ['category', 'food', 610],
      ['category', 'travel', 500],
      ['category', 'health', 400],
      ['category', 'books', 300],
      ['other', 'Other', 300],
      ['none', 'Uncategorized', 40],
    ],
  );
  assert.deepEqual(spendRow(spend, '2026-02').values, [0, 10, 0, 0, 0, 0, 40]);
  assert.equal(spendRow(spend, '2026-02').total, 50);
  assert.equal(spend.total, 2850);
});

test('spend: refunds lower their category in their month, which can go below zero', () => {
  const items = [
    item('2026-01-05', { amount: 100, category: 'travel' }),
    item('2026-01-09', { amount: -30, category: 'travel' }),
    item('2026-02-01', { amount: -20, category: 'travel' }),
    item('2026-02-02', { amount: 50, category: 'food' }),
  ];
  const { spend } = buildCharts(items, '2026');
  assert.deepEqual(
    spend.series.map((s) => s.name),
    ['food', 'travel'],
  );
  assert.deepEqual(spendRow(spend, '2026-01').values, [0, 70]);
  assert.deepEqual(spendRow(spend, '2026-02').values, [50, -20]);
  assert.equal(spendRow(spend, '2026-02').total, 30);
  assert.equal(spend.refunds, 2);
});

test('spend: every currency is listed with its own total; ways of writing one count as one', () => {
  const of = (...currencies) =>
    buildCharts(
      currencies.map((currency) => item('2026-01-05', { amount: 5, ...(currency && { currency }) })),
      '2026',
    ).spend.currencies;
  assert.deepEqual(of('₹', 'INR'), [{ name: '₹', total: 10 }]);
  assert.deepEqual(of('$', '€', '$'), [
    { name: '$', total: 10 },
    { name: '€', total: 5 },
  ]);
  assert.deepEqual(of('₹', ''), [
    { name: '₹', total: 5 },
    { name: '', total: 5 },
  ]);
});

test('entries and amounts of other years, and amounts that could not be read, are counted', () => {
  const { activity, spend } = buildCharts(
    [item('2026-01-05', { amount: 5 }), item('2025-01-05', { amount: 7 }), item('2026-01-06', { unread: 'amount' })],
    '2026',
  );
  assert.equal(activity.otherYears, 1);
  assert.deepEqual([spend.total, spend.otherYears, spend.unread, spend.noColumn], [5, 1, 1, false]);
  assert.equal(buildCharts([item('2026-01-06', { unread: 'column' })], '2026').spend.noColumn, true);
});

test('spend: rows with no month are reported, not plotted; no amounts means no series', () => {
  const { spend } = buildCharts([item(null, { amount: 9 })], '2026');
  assert.deepEqual(spend.series, []);
  assert.equal(spend.undated, 1);
});

test('analyze returns chart data computed from the parsed items', async () => {
  const sources = [{ id: 'S1', name: 'j.md', text: '## 2026-03-04\nShipped it, proud.\n\n## 2026-03-09\nLate night.', private: false }];
  const out = await runTask({ task: 'analyze', reviewType: 'personal', context: [], sources }, generate);
  assert.equal(out.activity.total, 2);
  assert.equal(out.days[0].entries[0].id, 'S1-L1');
  assert.equal(out.load.peak, null);
  assert.deepEqual(out.spend.series, []);
});
