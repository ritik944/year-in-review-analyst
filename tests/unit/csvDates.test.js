import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestSource } from '../../src/ingest.js';
import { cellDate } from '../../public/js/dates.js';
import { csvOrderQuestion, applyCsvOrder } from '../../public/js/csv.js';

const dates = (...cells) =>
  ingestSource({ id: 'S1', name: 'a.csv', text: ['id,date,amount', ...cells.map((c, i) => `${i},${c},5`)].join('\n') }).map(
    (i) => i.date ?? i.month,
  );

test('a date column is read in the usual ways of writing dates', () => {
  const cells = [
    '2026-03-12',
    '2026/3/12',
    '20260312',
    '2026-03-12T08:00:00Z',
    '12 Mar 2026',
    '12-Mar-26',
    '"Mar 12, 2026"',
    '"Thu, 12 March 2026"',
  ];
  assert.deepEqual(dates(...cells), Array(cells.length).fill('2026-03-12'));
  assert.deepEqual(dates('March 2026'), ['2026-03']);
  assert.deepEqual(dates('yesterday', '', '2026-02-30'), [null, null, null]);
});

test('one value above 12 settles day and month for the whole column', () => {
  assert.deepEqual(dates('03/04/2026', '25/04/2026'), ['2026-04-03', '2026-04-25']);
  assert.deepEqual(dates('03/04/26 14:05', '04/25/26 09:00'), ['2026-03-04', '2026-04-25']);
});

test('an unclear column is not guessed: the user is asked, and only the date cells change', () => {
  const text = 'id,note,date,amount\r\n03/04/2026,"a, 03/04/2026",03/04/2026 10:00,5\r\n2,b,2026-05-06,6';
  assert.deepEqual(
    ingestSource({ id: 'S1', name: 'a.csv', text }).map((i) => i.date),
    [null, '2026-05-06'],
  );
  assert.deepEqual(csvOrderQuestion(text), { sample: '03/04/2026 10:00', dmy: '2026-04-03', mdy: '2026-03-04' });
  const answered = applyCsvOrder(text, 'dmy');
  assert.equal(answered, text.replace(',03/04/2026 10:00', ',2026-04-03 10:00'));
  assert.equal(csvOrderQuestion(answered), null);
  assert.equal(csvOrderQuestion('date,amount\n25/04/2026,5'), null, 'nothing to ask');
  assert.equal(csvOrderQuestion('name,amount\n03/04/2026,5'), null, 'not a date column');
});

test('a column that contradicts itself asks only about the unclear rows', () => {
  const text = 'date\n25/04/2026\n04/25/2026\n03/04/2026';
  assert.equal(csvOrderQuestion(text).sample, '03/04/2026');
  assert.equal(applyCsvOrder(text, 'mdy'), 'date\n25/04/2026\n04/25/2026\n2026-03-04');
});

test('cellDate says when a cell is ambiguous', () => {
  assert.equal(cellDate('03/04/2026').ambiguous, true);
  assert.equal(cellDate('no date here'), null);
});
