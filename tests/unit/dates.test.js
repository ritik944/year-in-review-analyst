import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DATED_MARK, detectOrder, lineDate, splitEntries, orderQuestion, applyOrder } from '../../public/js/dates.js';
import { needsOrganizing, countItems } from '../../public/js/sourceMeta.js';

const dateOf = (line, order) => lineDate(line, order)?.date ?? null;

test('new formats are read at the start of a line or heading', () => {
  for (const line of ['12 March 2026', '## 12th Mar 2026 - Standup', 'March 12, 2026: standup', 'Mar 12 2026', '# Sept. 12 2026 notes']) {
    assert.match(dateOf(line), /^2026-(03|09)-12$/, line);
  }
  assert.equal(dateOf('13/03/2026 call'), '2026-03-13');
  assert.equal(dateOf('03.13.2026 call'), '2026-03-13');
  assert.equal(lineDate('## March 12, 2026 - Standup').rest, 'Standup');
});

test('a date in the middle of a sentence does not count', () => {
  for (const line of [
    'due by March 3',
    'Meeting on 12 March 2026, standup',
    'we said 12/03/2026',
    'March was long',
    'May 2026 be better',
  ]) {
    assert.equal(lineDate(line), null, line);
  }
});

test('month-only headings give a month and no date', () => {
  for (const line of ['## March 2026', 'March 2026', 'Mar 2026:', '## 2026-03 Vendor review', '# March 2026 retro']) {
    const hit = lineDate(line);
    assert.equal(hit?.month, '2026-03', line);
    assert.equal(hit.date, null, line);
  }
  assert.equal(lineDate('2026-03 numbers look odd'), null);
  assert.equal(lineDate('## 2026-13 nope'), null);
});

test('an ambiguous numeric date is not guessed; evidence in the same file settles it', () => {
  assert.equal(dateOf('03/04/2026 call'), null);
  assert.equal(lineDate('03/04/2026 call').ambiguous, true);
  assert.equal(dateOf('03/03/2026 call'), '2026-03-03');
  assert.equal(detectOrder(['03/04/2026 a', '25/04/2026 b']), 'dmy');
  assert.equal(detectOrder(['03/04/2026 a', '04/25/2026 b']), 'mdy');
  assert.equal(detectOrder(['25/04/2026 a', '04/25/2026 b']), null);
  assert.equal(detectOrder(['03/04/2026 a']), null);
  const [first] = splitEntries('03/04/2026 call\n25/04/2026 other');
  assert.equal(first.date, '2026-04-03');
});

test('impossible dates are rejected', () => {
  for (const line of ['31/02/2026', '30 February 2026', '29 February 2026', 'April 31, 2026', '13/13/2026']) {
    const hit = lineDate(line, 'dmy');
    assert.equal(hit.date, null, line);
    assert.equal(hit.month, null, line);
  }
  assert.equal(dateOf('29 February 2028'), '2028-02-29');
});

test('an unresolved date starts an undated entry rather than joining the one before', () => {
  const entries = splitEntries('12 March 2026 one\n03/04/2026 two');
  assert.deepEqual(
    entries.map((e) => [e.date, e.text.trim()]),
    [
      ['2026-03-12', 'one'],
      [null, '03/04/2026 two'],
    ],
  );
});

test("the user's answer rewrites only the ambiguous line-start dates", () => {
  const text = '03/04/2026 call\nagreed for 05/06/2026\n## 07/08/2026 review';
  assert.deepEqual(orderQuestion(text), { sample: '03/04/2026', dmy: '2026-04-03', mdy: '2026-03-04' });
  assert.equal(applyOrder(text, 'dmy'), '2026-04-03 call\nagreed for 05/06/2026\n## 2026-08-07 review');
  assert.equal(orderQuestion(applyOrder(text, 'mdy')), null);
});

test('WhatsApp line prefixes count as dates', () => {
  assert.equal(dateOf('[13/03/26, 10:15:32 PM] Ana: hi'), '2026-03-13');
  assert.equal(dateOf('3/13/26, 9:05\u202fa.m. - Ana: hi'), '2026-03-13');
});

test('in a marked file only "## date" headings start entries', () => {
  const text = `${DATED_MARK}\n## 2026-03 Vendor\n12 March 2026 is in the body\nmoved to 2026-04-01\n## 2026-05-02\nnext`;
  const entries = splitEntries(text);
  assert.deepEqual(
    entries.map((e) => [e.line, e.date, e.month]),
    [
      [2, null, '2026-03'],
      [5, '2026-05-02', '2026-05'],
    ],
  );
  assert.match(entries[0].text, /Vendor 12 March 2026 is in the body moved to 2026-04-01/);
});

test('needsOrganizing: poorly dated text only, never calendars or CSVs', () => {
  assert.equal(needsOrganizing('t.txt', 'Meeting on 12 March 2026\nwe talked\nand talked'), true);
  assert.equal(needsOrganizing('j.md', '# My journal\n## 2026-01-01\nA long enough dated entry about the first day.'), false);
  assert.equal(needsOrganizing('e.csv', 'a,b\n1,2'), false);
  assert.equal(needsOrganizing('c.ics', 'BEGIN:VCALENDAR'), false);
  assert.equal(needsOrganizing('p.md', ''), false);
  assert.equal(countItems('j.md', '12 March 2026\nhello\nMarch 14, 2026\nworld'), 2);
});

test('year-first lines keep their existing ISO reading', () => {
  const [entry] = splitEntries('2026-03-12 10:15 - Sync');
  assert.deepEqual([entry.date, entry.text], ['2026-03-12', '10:15 - Sync']);
});

test("the user's answer also settles two-digit chat years", () => {
  const text = 'Notes\n3/4/26, 10:15 - hello';
  assert.equal(orderQuestion(applyOrder(text, 'dmy')), null);
  assert.match(applyOrder(text, 'dmy'), /^Notes\n2026-04-03, 10:15/);
});
