import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreYear, yearPayload, yearPrint, snapshot } from '../../public/js/persist.js';

const blank = () => ({
  owner: null,
  sessionId: null,
  sources: [],
  insights: [],
  evidence: {},
  context: [],
  privateEvidenceIds: [],
  stage: 'bring',
  visited: [],
  plan: null,
  story: null,
  reviewType: 'personal',
});
const year = () => ({
  ...blank(),
  owner: 'u1',
  sessionId: 'abc',
  sources: [{ id: 'S1', name: 'private.md', text: 'secret line', private: true }],
  evidence: { 'S1-L1': { date: '2026-01-01', text: 'secret line' } },
  insights: [{ id: 'I1' }],
});

test('the saved year keeps private text but not the server session id', () => {
  const raw = yearPayload(year());
  assert.ok(raw.includes('secret line'));
  assert.equal(JSON.parse(raw).sessionId, null);
});

test('restoring gives the year back, and private text still stays out of tab storage', () => {
  const back = restoreYear(yearPayload(year()), 'u1', blank());
  assert.deepEqual(back, { ...year(), sessionId: null });
  assert.ok(!JSON.stringify(snapshot(back)).includes('secret line'));
});

test('no source is lost: any id the server accepts, and the plain facts kept with a source', () => {
  const sources = [
    { id: 'S7', name: 'later.md', text: 'a', private: false, modified: '2026-03-01', chat: true },
    { id: 'S142', name: 'chat.txt', text: 'b', private: true, cut: 1200 },
  ];
  const saved = { ...year(), sources };
  const back = restoreYear(yearPayload(saved), 'u1', blank());
  assert.deepEqual(back.sources, sources);
  assert.equal(yearPrint(back), yearPrint(saved), 'nothing reads as unsaved after opening');
});

test('a saved year of another user, or unreadable text, is refused', () => {
  assert.equal(restoreYear(yearPayload(year()), 'u2', blank()), null);
  for (const raw of ['not json', 'null', '[]', '{}']) assert.equal(restoreYear(raw, 'u1', blank()), null, raw);
});

test('decrypted content is untrusted: wrong shapes and unknown keys are dropped', () => {
  const raw = JSON.stringify({
    owner: 'u1',
    sessionId: 'stolen',
    sources: [
      { id: 'S1', name: 'ok.md', text: 'fine', private: 'yes', extra: 1 },
      { id: 'S1', name: 'same id.md', text: 'x' },
      { id: 'X9', name: 'bad id', text: 'x' },
      { id: 'S0123', name: 'bad id too', text: 'x' },
      { id: 'S2', name: 'no text' },
      null,
    ],
    insights: 'not a list',
    evidence: [],
    context: ['note', 5, 'x'.repeat(600)],
    visited: [null, 'see'],
    plan: { goals: 'nope' },
    story: { title: 't' },
    reviewType: 'admin',
    injected: true,
    __proto__: { polluted: true },
  });
  const back = restoreYear(raw, 'u1', blank());
  assert.deepEqual(back, {
    ...blank(),
    owner: 'u1',
    sources: [{ id: 'S1', name: 'ok.md', text: 'fine', private: true }],
    context: ['note', 'x'.repeat(500)],
    visited: ['see'],
  });
});

test('yearPrint ignores where the user is looking, but not what the year contains', () => {
  const a = year();
  assert.equal(yearPrint(a), yearPrint({ ...a, stage: 'plan', visited: ['see'], sessionId: null }));
  assert.notEqual(yearPrint(a), yearPrint({ ...a, context: ['new'] }));
});
