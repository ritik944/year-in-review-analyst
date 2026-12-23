import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSegments } from '../../src/organize.js';
import { filterForStory } from '../../src/privacy.js';
import { ingestSource } from '../../src/ingest.js';
import { organizedMarkdown } from '../../public/js/organizeText.js';
import { DATED_MARK } from '../../public/js/dates.js';
import { chatToMarkdown, isChat } from '../../public/js/connectors/whatsapp.js';

const claimed = (line, claim) =>
  buildSegments([line], [{ startLine: 1, endLine: 1, title: 't', basis: 'explicit', dateQuote: line, ...claim }])[0].basis;

test('a date is "explicit" only when the quoted words name that month, day and year', () => {
  const line = 'We met on 12 April 2026 to plan 3 things';
  assert.equal(claimed(line, { date: '2026-04-12' }), 'explicit');
  assert.equal(claimed(line, { date: '2026-03-12' }), 'inferred');
  assert.equal(claimed(line, { date: '2019-04-12' }), 'inferred');
  assert.equal(claimed(line, { month: '2026-09', dateQuote: '3 things' }), 'inferred');
  assert.equal(claimed('met 12 April', { date: '2026-04-12' }), 'inferred'); // the year is written nowhere
  assert.equal(claimed('met 03/04/2026', { date: '2026-03-04' }), 'inferred'); // nothing settles day or month
  assert.equal(claimed('met 13/04/2026', { date: '2026-04-13' }), 'explicit');
  assert.equal(claimed('closed in 04/2026', { month: '2026-04' }), 'explicit');
  assert.equal(claimed('## 2026-04-12 kickoff', { date: '2026-04-12' }), 'explicit');
});

test('a long section is cut into several entries, so none of it is dropped', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}: we talked about the plan for the quarter at length.`);
  const text = organizedMarkdown([{ title: 'Planning', date: null, month: '2026-03', lines }]);
  const items = ingestSource({ id: 'S1', name: 'notes.md', text });
  assert.ok(!items.some((i) => i.truncated));
  assert.ok(items.every((i) => i.month === '2026-03'));
  assert.match(items.map((i) => i.text).join(' '), /Line 39:/);
});

test('organizing again does not copy the app marker into the entries', () => {
  const text = organizedMarkdown([{ title: 't', date: '2026-01-02', month: '2026-01', lines: [DATED_MARK, 'hi'] }]);
  assert.equal(text.split(DATED_MARK).length, 2);
});

test('an insight citing an old line of a private source stays out of the story', () => {
  const items = [{ id: 'S1-L2', sourceId: 'S1', date: null, month: null, text: 'secret' }];
  const insights = [{ id: 'I1', title: 'from the secret', evidenceIds: ['S1-L12'] }];
  assert.deepEqual(filterForStory(items, [{ id: 'S1', private: true }], insights).insights, []);
});

test('short chats and chats full of group notices are still chats', () => {
  const notice = '13/03/2026, 10:00 - Messages and calls are end-to-end encrypted.';
  assert.equal(isChat(`${notice}\n13/03/2026, 10:01 - Ana: hi`), true);
  const joins = ['Bo', 'Cy', 'Di', 'Ed', 'Fay'].map((n) => `13/03/2026, 10:00 - Ana added ${n}`);
  const text = [...joins, '13/03/2026, 10:01 - Ana: hi', '13/03/2026, 10:02 - Bo: hey'].join('\n');
  assert.equal(chatToMarkdown(text).messages, 2);
});
