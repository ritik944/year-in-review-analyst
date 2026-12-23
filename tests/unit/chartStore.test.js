import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../../public/js/persist.js';

const state = {
  owner: 'u',
  sources: [
    { id: 'S1', name: 'journal.md', text: 'public', private: false },
    { id: 'S2', name: 'private.md', text: 'secret therapy', private: true },
  ],
  evidence: { 'S3-L1': { text: 'secret from a removed source' } },
  privateEvidenceIds: ['S1-L2'],
  sealedSources: ['S3'],
  charts: {
    days: [
      {
        date: '2026-01-01',
        count: 4,
        entries: [
          { id: 'S1-L1', text: 'public line' },
          { id: 'S1-L2', text: 'secret private line' },
          { id: 'S2-L1', text: 'secret therapy' },
          { id: 'S3-L4', text: 'secret removed' },
        ],
      },
    ],
  },
};

test('chart entries of private sources, private lines and removed private sources are never stored', () => {
  const stored = snapshot(state);
  assert.ok(!JSON.stringify(stored).includes('secret'));
  assert.deepEqual(stored.charts.days[0].entries, [{ id: 'S1-L1', text: 'public line' }]);
  assert.equal(stored.charts.days[0].count, 4, 'the count is only a number and is kept');
  assert.equal(state.charts.days[0].entries.length, 4, 'memory is untouched');
});

test('a state without charts is stored as before', () => {
  assert.equal(snapshot({ ...state, charts: null }).charts, null);
});
