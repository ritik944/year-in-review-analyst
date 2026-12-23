import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundEventGraph } from '../../src/grounding.js';

const event = (id, date, evidenceIds) => ({ id, date, title: id, kind: 'milestone', evidenceIds });
const events = [
  event('E1', '2026-03-12', ['S1-L1']),
  event('E2', '2026-05-29', ['S1-L2']),
  event('E3', '2026-06-02', ['S1-L3']),
  event('E4', '2026-07-01', ['S1-L4']),
  event('E5', '2026-10-02', ['S1-L5']),
];
const valid = new Set(['S1-L1', 'S1-L2', 'S1-L3', 'S1-L4', 'S1-L5', 'S1-L9']);
const ends = (from, to, evidenceIds) =>
  groundEventGraph(events, [{ from, to, relation: 'led_to', reason: 'r', evidenceIds }], valid).links.map((l) => `${l.from}>${l.to}`);

test('a link whose evidence belongs to another event is attached to that event', () => {
  assert.deepEqual(ends('E2', 'E3', ['S1-L2', 'S1-L4']), ['E2>E4']);
  assert.deepEqual(ends('E3', 'E5', ['S1-L4', 'S1-L5']), ['E4>E5']);
});

test('a part of a long entry counts as that entry', () => {
  const parts = new Set([...valid, 'S1-L1000004']);
  const links = [{ from: 'E2', to: 'E3', relation: 'led_to', reason: 'r', evidenceIds: ['S1-L2', 'S1-L1000004'] }];
  assert.equal(groundEventGraph(events, links, parts).links[0].to, 'E4');
});

test('a link that is unclear, or would run backwards once corrected, is dropped', () => {
  assert.deepEqual(ends('E2', 'E3', ['S1-L1', 'S1-L5']), []);
  assert.deepEqual(ends('E3', 'E4', ['S1-L3', 'S1-L1']), []);
});

test('a link that cites both ends, only one, or lines of no event stays as it is', () => {
  assert.deepEqual(ends('E2', 'E4', ['S1-L2', 'S1-L4', 'S1-L3']), ['E2>E4']);
  assert.deepEqual(ends('E2', 'E4', ['S1-L2']), ['E2>E4']);
  assert.deepEqual(ends('E2', 'E4', ['S1-L9']), ['E2>E4']);
});
