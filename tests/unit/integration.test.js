// Rules that only matter once the organizer, charts, connectors and vault are together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterForStory } from '../../src/privacy.js';
import { ingestSource, monthlyStats } from '../../src/ingest.js';
import { buildCharts } from '../../src/charts.js';
import { missingPrivateText } from '../../public/js/persist.js';

const source = (id, name, text, isPrivate = false) => ({ id, name, text, private: isPrivate });

test('an insight citing a source that is no longer there stays out of the story', () => {
  const kept = source('S2', 'journal.md', '2026-03-01 A public line');
  const insights = [
    { id: 'I1', evidenceIds: ['S1-L1'] },
    { id: 'I2', evidenceIds: ['S2-L1'] },
    { id: 'I3', evidenceIds: [] },
  ];
  const out = filterForStory(ingestSource(kept), [kept], insights);
  assert.deepEqual(
    out.insights.map((i) => i.id),
    ['I2', 'I3'],
  );
});

const csv = (...rows) => ingestSource(source('S1', 'spend.csv', ['date,amount,category', ...rows].join('\n')));

test('amounts with thousands separators or a currency sign are read whole', () => {
  const items = csv(
    '2026-01-01,"1,200",Rent',
    '2026-01-02,$12.50,Food',
    '2026-01-03,"₹1,20,000",Rent',
    '2026-01-04,-$5,Food',
    '2026-01-05,USD 40,Food',
  );
  assert.deepEqual(
    items.map((i) => i.amount),
    [1200, 12.5, 120000, -5, 40],
  );
});

test('an amount that could mean two things is left out, not guessed', () => {
  const items = csv('2026-01-01,"12,50",Food', '2026-01-02,about 5,Food', '2026-01-03,,Food');
  assert.deepEqual(
    items.map((i) => i.amount),
    [undefined, undefined, undefined],
  );
});

test('a literal backslash before n in a calendar title is kept', () => {
  const ics = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260101T100000Z\nSUMMARY:C:\\\\new\\, plan\\nnotes\nEND:VEVENT\nEND:VCALENDAR';
  assert.equal(ingestSource(source('S1', 'a.ics', ics))[0].text, 'C:\\new, plan notes');
});

test('a long month-only entry counts once everywhere', () => {
  const items = ingestSource(source('S1', 'notes.md', `## March 2026\n${'A sentence about the work. '.repeat(40)}`));
  assert.ok(items.length > 1 && items.every((i) => i.date === null && i.month === '2026-03'));
  assert.equal(monthlyStats(items)['2026-03'].entries, 1);
  const charts = buildCharts(items, '2026');
  assert.equal(charts.activity.noDay, 1);
  assert.equal(charts.activity.total, 0);
});

test('private text counts as missing only for sources that are still there', () => {
  const state = (sources, privateEvidenceIds = [], evidence = {}) => ({ sources, privateEvidenceIds, evidence });
  assert.equal(missingPrivateText(state([source('S1', 'a', '', true)])), true);
  assert.equal(missingPrivateText(state([source('S1', 'a', 'x')], ['S1-L2'])), true);
  assert.equal(missingPrivateText(state([source('S1', 'a', 'x')], ['S1-L2'], { 'S1-L1000002': {} })), false, 'another part is there');
  assert.equal(missingPrivateText(state([source('S1', 'a', 'x')], ['S3-L2'])), false, 'its source was removed');
  assert.equal(missingPrivateText(state([source('S1', 'a', 'x', true)], ['S1-L2'])), false, 'the whole source is here');
});
