import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestSource, monthlyStats, coverage } from '../../src/ingest.js';

test('markdown journal: dated headings start entries, following lines are folded in', () => {
  const text = '# 2026-03-04 Launch day\nShipped the release.\nFelt tired.\n\n## 2026-04-01: Rest\nTook a day off.';
  const items = ingestSource({ id: 'S1', name: 'journal.md', text });
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'S1-L1');
  assert.equal(items[0].month, '2026-03');
  assert.match(items[0].text, /Launch day Shipped the release\. Felt tired\./);
  assert.equal(items[1].date, '2026-04-01');
  assert.equal(items[1].text, 'Rest Took a day off.');
});

test('undated text becomes an undated item with no month', () => {
  const [item] = ingestSource({ id: 'S2', name: 'notes.txt', text: 'just a thought' });
  assert.equal(item.date, null);
  assert.equal(item.month, null);
});

test('CSV: parses amount, category, quoted commas and line-based ids', () => {
  const text = 'date,description,amount,category\n2026-01-05,"Coffee, beans",12.5,food\n2026-01-09,Train,30,travel\n';
  const items = ingestSource({ id: 'S3', name: 'spend.csv', text });
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'S3-L2');
  assert.equal(items[0].amount, 12.5);
  assert.equal(items[0].category, 'food');
  assert.match(items[0].text, /Coffee, beans/);
  assert.equal(items[1].month, '2026-01');
});

test('.ics calendar: SUMMARY, duration hours, folded lines, all-day events', () => {
  const text = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20260310T090000Z',
    'DTEND:20260310T113000Z',
    'SUMMARY:Planning\\, big',
    ' picture',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20260320',
    'SUMMARY:Holiday',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const items = ingestSource({ id: 'S4', name: 'cal.ics', text });
  assert.equal(items.length, 2);
  assert.equal(items[0].hours, 2.5);
  assert.equal(items[0].text, 'Planning, bigpicture (2.5h)');
  assert.equal(items[0].id, 'S4-L2');
  assert.equal(items[1].date, '2026-03-20');
  assert.equal(items[1].hours, undefined);
});

test('monthlyStats sums entries, spend and meeting hours per month', () => {
  const stats = monthlyStats([
    { id: 'a', sourceId: 'S1', date: '2026-01-01', month: '2026-01', text: 'x', amount: 10.005 },
    { id: 'b', sourceId: 'S1', date: '2026-01-02', month: '2026-01', text: 'y', hours: 1.5 },
    { id: 'c', sourceId: 'S1', date: null, month: null, text: 'z' },
  ]);
  assert.deepEqual(Object.keys(stats), ['2026-01']);
  assert.equal(stats['2026-01'].entries, 2);
  assert.equal(stats['2026-01'].meetingHours, 1.5);
  assert.ok(Math.abs(stats['2026-01'].spend - 10.01) < 0.011);
});

test('coverage lists all 12 months of the dominant year and flags thin months', () => {
  const mk = (month, n) =>
    Array.from({ length: n }, (_, i) => ({ id: `${month}-${i}`, sourceId: 'S1', date: `${month}-01`, month, text: 't' }));
  const cov = coverage([...mk('2026-02', 5), ...mk('2026-03', 2), ...mk('2025-12', 1)]);
  assert.equal(cov.length, 12);
  assert.equal(cov[0].month, '2026-01');
  assert.equal(cov[1].thin, false);
  assert.equal(cov[2].thin, true);
  assert.equal(cov[0].items, 0);
});

test('ingestSource is memoized by content: same id, name and text reuse the parsed items', () => {
  const src = { id: 'S7', name: 'memo.md', text: '## 2026-02-02\nCached entry.' };
  const first = ingestSource(src);
  assert.equal(ingestSource({ ...src }), first);
  assert.notEqual(ingestSource({ ...src, text: `${src.text}\nMore.` }), first);
  assert.notEqual(ingestSource({ ...src, id: 'S8' }), first);
  assert.equal(ingestSource({ ...src, id: 'S8' })[0].id, 'S8-L1');
});
