import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RequestSchema } from '../../src/schemas.js';

const src = (over = {}) => ({ id: 'S1', name: 'a.md', text: '2026-01-01 hi', ...over });
const insight = { id: 'I1', type: 'pattern', title: 't', explanation: 'e', confidence: 'high' };

test('valid analyze request gets defaults', () => {
  const r = RequestSchema.parse({ task: 'analyze', sources: [src()] });
  assert.equal(r.reviewType, 'personal');
  assert.deepEqual(r.context, []);
  assert.equal(r.sources[0].private, false);
});

test('rejects unknown task, no sources, bad source id', () => {
  assert.equal(RequestSchema.safeParse({ task: 'nope', sources: [src()] }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: [] }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: [src({ id: 'x1' })] }).success, false);
});

test('size caps: sources, text, question, pushback, context', () => {
  const six = Array.from({ length: 6 }, (_, i) => src({ id: `S${i + 1}` }));
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: six }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: [src({ text: 'x'.repeat(200_001) })] }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'ask', sources: [src()], question: 'x'.repeat(1001) }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'ask', sources: [src()], question: 'ok?' }).success, true);
  assert.equal(RequestSchema.safeParse({ task: 'challenge', sources: [src()], insight, pushback: 'y'.repeat(2001) }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: [src()], context: ['x'.repeat(501)] }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sources: [src()], context: Array(11).fill('n') }).success, false);
});

test('story accepts privateEvidenceIds, challenge requires a pushback', () => {
  assert.equal(
    RequestSchema.safeParse({ task: 'story', sources: [src({ private: true })], insights: [insight], privateEvidenceIds: ['S1-L1'] })
      .success,
    true,
  );
  assert.equal(RequestSchema.safeParse({ task: 'challenge', sources: [src()], insight }).success, false);
});

test('analyze output accepts events and rejects an unknown kind', async () => {
  const { AnalyzeOutput } = await import('../../src/schemas.js');
  const base = { insights: [], monthlyEnergy: [], plan: { goals: [], stopDoing: [] } };
  const ok = AnalyzeOutput.parse({
    ...base,
    events: [{ date: '2026-06-03', title: 'Role change', kind: 'turning_point', evidenceIds: ['S1-L1'] }],
  });
  assert.equal(ok.events.length, 1);
  assert.deepEqual(AnalyzeOutput.parse(base).events, []);
  const bad = { date: '2026-06-03', title: 't', kind: 'party', evidenceIds: [] };
  assert.equal(AnalyzeOutput.safeParse({ ...base, events: [bad] }).success, false);
});

test('follow-ups take exactly one of sources or a sessionId; analyze always needs sources', () => {
  const sessionId = 'a'.repeat(64);
  assert.equal(RequestSchema.safeParse({ task: 'plan', sessionId }).success, true);
  assert.equal(RequestSchema.safeParse({ task: 'story', sessionId, privateSourceIds: ['S2'] }).success, true);
  assert.equal(RequestSchema.safeParse({ task: 'plan', sessionId, sources: [src()] }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'plan' }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'plan', sessionId: 'not-a-session' }).success, false);
  assert.equal(RequestSchema.safeParse({ task: 'analyze', sessionId }).success, false);
});
