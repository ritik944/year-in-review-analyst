import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, restore } from '../../public/js/persist.js';

const state = {
  owner: 'user-a',
  sources: [
    { id: 'S1', name: 'journal.md', text: 'public text', private: false },
    { id: 'S2', name: 'private.md', text: 'secret therapy notes', private: true },
  ],
  evidence: { 'S1-L1': { text: 'public line' }, 'S1-L2': { text: 'line marked private' }, 'S2-L1': { text: 'secret line' } },
  privateEvidenceIds: ['S1-L2'],
  insights: [{ id: 'I1' }],
};

test('snapshot never contains the text of private sources or private evidence lines', () => {
  const stored = snapshot(state);
  const json = JSON.stringify(stored);
  assert.ok(!json.includes('secret'));
  assert.ok(!json.includes('line marked private'));
  assert.deepEqual(stored.sources[1], { id: 'S2', name: 'private.md', text: '', private: true });
  assert.deepEqual(Object.keys(stored.evidence), ['S1-L1']);
  assert.equal(stored.sources[0].text, 'public text');
  assert.equal(state.sources[1].text, 'secret therapy notes', 'the in-memory state is untouched');
});

test('restore returns the saved state only for the same owner; garbage or other owners yield {}', () => {
  const raw = JSON.stringify(snapshot(state));
  assert.deepEqual(restore(raw, 'user-a').insights, [{ id: 'I1' }]);
  assert.deepEqual(restore(raw, 'user-b'), {});
  assert.deepEqual(restore(JSON.stringify({ insights: [] }), 'user-a'), {});
  assert.deepEqual(restore('{not json', 'user-a'), {});
  assert.deepEqual(restore(null, 'user-a'), {});
});
