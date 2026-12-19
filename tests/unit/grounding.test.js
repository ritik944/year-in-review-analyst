import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundInsight, groundOutput } from '../../src/grounding.js';

const valid = new Set(['S1-L1', 'S1-L2', 'S1-L3']);

test('invalid evidence ids are dropped', () => {
  const out = groundInsight({ evidenceIds: ['S1-L1', 'S9-L9', 'S1-L2'], confidence: 'high', evidenceNote: 'ok' }, valid);
  assert.deepEqual(out.evidenceIds, ['S1-L1', 'S1-L2']);
  assert.equal(out.confidence, 'high');
});

test('fewer than 2 valid ids forces low confidence and a "Thin evidence" note', () => {
  const out = groundInsight({ evidenceIds: ['S1-L1', 'nope'], confidence: 'high', evidenceNote: '' }, valid);
  assert.equal(out.confidence, 'low');
  assert.match(out.evidenceNote, /^Thin evidence: based on 1 item/);
  const none = groundInsight({ evidenceIds: [] }, valid);
  assert.match(none.evidenceNote, /based on 0 item/);
});

test('analyze: plan links to unknown insights are removed and monthly evidence filtered', () => {
  const output = {
    insights: [{ id: 'I1', evidenceIds: ['S1-L1', 'S1-L2'], confidence: 'high' }],
    monthlyEnergy: [{ month: '2026-01', evidenceIds: ['S1-L1', 'bad'] }],
    plan: { goals: [{ linkedInsightIds: ['I1', 'I99'] }], stopDoing: [] },
  };
  const out = groundOutput('analyze', output, valid);
  assert.deepEqual(out.monthlyEnergy[0].evidenceIds, ['S1-L1']);
  assert.deepEqual(out.plan.goals[0].linkedInsightIds, ['I1']);
});

test('ask: thin evidence overrides sufficiency; challenge grounds the revised insight', () => {
  const ask = groundOutput('ask', { answer: 'a', evidenceIds: ['S1-L1', 'zzz'], evidenceSufficiency: 'sufficient' }, valid);
  assert.equal(ask.evidenceSufficiency, 'thin');
  const ch = groundOutput('challenge', { revisedInsight: { evidenceIds: ['S1-L1'], confidence: 'high' } }, valid);
  assert.equal(ch.revisedInsight.confidence, 'low');
});

test('plan: only known insight ids survive', () => {
  const out = groundOutput('plan', { plan: { goals: [{ linkedInsightIds: ['I1', 'I2'] }], stopDoing: [] } }, valid, new Set(['I2']));
  assert.deepEqual(out.plan.goals[0].linkedInsightIds, ['I2']);
});

test('analyze: events without valid evidence are dropped, titles capped, sorted and limited to 12', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-01-${String(28 - i).padStart(2, '0')}`,
    title: 'x'.repeat(80),
    kind: 'high',
    evidenceIds: ['S1-L1'],
  }));
  const events = [{ date: '2026-02-01', title: 'ghost', kind: 'low', evidenceIds: ['S9-L9'] }, ...many];
  const out = groundOutput('analyze', { insights: [], monthlyEnergy: [], events, plan: { goals: [], stopDoing: [] } }, valid);
  assert.equal(out.events.length, 12);
  assert.ok(out.events.every((e) => e.title.length <= 60 && e.evidenceIds.length === 1));
  assert.ok(!out.events.some((e) => e.title === 'ghost'));
  assert.deepEqual(
    out.events.map((e) => e.date),
    [...out.events.map((e) => e.date)].sort(),
  );
});
