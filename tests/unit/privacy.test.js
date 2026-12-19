import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterForStory, findLeaks, redactLeaks } from '../../src/privacy.js';

const items = [
  { id: 'S1-L1', sourceId: 'S1', date: '2026-01-01', month: '2026-01', text: 'Public launch went well for the whole team' },
  { id: 'S2-L1', sourceId: 'S2', date: '2026-01-02', month: '2026-01', text: 'Started therapy sessions for burnout symptoms' },
  { id: 'S1-L2', sourceId: 'S1', date: '2026-02-01', month: '2026-02', text: 'Salary negotiation details with my manager' },
];
const sources = [
  { id: 'S1', private: false },
  { id: 'S2', private: true },
];
const insights = [
  { id: 'I1', evidenceIds: ['S1-L1'] },
  { id: 'I2', evidenceIds: ['S1-L1', 'S2-L1'] },
  { id: 'I3', evidenceIds: ['S1-L2'], private: true },
  { id: 'I4', evidenceIds: ['S1-L2'] },
];

test('private sources and private-citing/flagged insights are removed, with counts', () => {
  const out = filterForStory(items, sources, insights);
  assert.deepEqual(
    out.items.map((i) => i.id),
    ['S1-L1', 'S1-L2'],
  );
  assert.deepEqual(
    out.insights.map((i) => i.id),
    ['I1', 'I4'],
  );
  assert.deepEqual(out.excluded, { sources: 1, insights: 2, evidence: 1 });
});

test('privateEvidenceIds exclude single lines and insights that cite them', () => {
  const out = filterForStory(items, sources, insights, ['S1-L2']);
  assert.deepEqual(
    out.items.map((i) => i.id),
    ['S1-L1'],
  );
  assert.deepEqual(
    out.insights.map((i) => i.id),
    ['I1'],
  );
  assert.equal(out.excluded.evidence, 2);
});

test('findLeaks catches ids and partial text quotes, ignores clean stories', () => {
  const priv = [items[1]];
  assert.deepEqual(findLeaks({ body: 'All good, nothing sensitive.' }, priv), []);
  assert.deepEqual(findLeaks({ body: 'see S2-L1' }, priv), ['S2-L1']);
  assert.deepEqual(findLeaks({ body: 'I was Started THERAPY sessions for burnout' }, priv), ['S2-L1']);
});

test('redactLeaks replaces only the leaking fields', () => {
  const story = {
    title: 'My year',
    sections: [
      { heading: 'Health', body: 'Started therapy sessions for burnout symptoms' },
      { heading: 'Work', body: 'Shipped it.' },
    ],
  };
  const out = redactLeaks(story, [items[1]]);
  assert.equal(out.title, 'My year');
  assert.equal(out.sections[0].body, '[redacted]');
  assert.equal(out.sections[1].body, 'Shipped it.');
  assert.equal(findLeaks(out, [items[1]]).length, 0);
});
