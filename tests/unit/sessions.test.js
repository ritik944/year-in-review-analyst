import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnalysisSessions } from '../../src/sessions.js';

const sources = [
  { id: 'S1', name: 'journal.md', text: '## 2026-03-04\nShipped it.\n\n## 2026-04-01\nRested.', private: false },
  { id: 'S2', name: 'private.md', text: '## 2026-05-02\nTherapy session notes.', private: true },
];

test('put stores parsed items and metadata (never raw text); get returns them for the same user', () => {
  const sessions = new AnalysisSessions();
  const put = sessions.put('user-a', sources);
  assert.match(put.sessionId, /^[a-f0-9]{64}$/);
  assert.equal(put.items.length, 3);
  const hit = sessions.get('user-a', put.sessionId);
  assert.deepEqual(hit.items, put.items);
  assert.deepEqual(hit.sources, [
    { id: 'S1', name: 'journal.md', private: false },
    { id: 'S2', name: 'private.md', private: true },
  ]);
  assert.ok(!JSON.stringify(sessions.store.get(put.sessionId).sources).includes('Therapy'));
});

test('another user, an unknown id or an expired session is rejected with SESSION_EXPIRED', async () => {
  const sessions = new AnalysisSessions({ ttlMs: 20 });
  const { sessionId } = sessions.put('user-a', sources);
  assert.throws(() => sessions.get('user-b', sessionId), { code: 'SESSION_EXPIRED', status: 409 });
  assert.throws(() => sessions.get('user-a', 'f'.repeat(64)), { code: 'SESSION_EXPIRED' });
  assert.equal(sessions.get('user-a', sessionId).items.length, 3);
  await new Promise((r) => setTimeout(r, 40));
  assert.throws(() => sessions.get('user-a', sessionId), { code: 'SESSION_EXPIRED' });
});

test('privateSourceIds from the request replace the stored private flags', () => {
  const sessions = new AnalysisSessions();
  const { sessionId } = sessions.put('user-a', sources);
  const flags = (ids) => sessions.get('user-a', sessionId, ids).sources.map((s) => s.private);
  assert.deepEqual(flags(undefined), [false, true]);
  assert.deepEqual(flags(['S1']), [true, false]);
  assert.deepEqual(flags([]), [false, false]);
});

test('the same content gets the same id per user; oversized input is parsed but not stored', () => {
  const sessions = new AnalysisSessions({ maxChars: 10 });
  assert.equal(new AnalysisSessions().put('u', sources).sessionId, new AnalysisSessions().put('u', sources).sessionId);
  assert.notEqual(new AnalysisSessions().put('u', sources).sessionId, new AnalysisSessions().put('v', sources).sessionId);
  const big = sessions.put('user-a', sources);
  assert.equal(big.sessionId, undefined);
  assert.equal(big.items.length, 3);
  assert.throws(() => sessions.get('user-a', big.contentId), { code: 'SESSION_EXPIRED' });
});
