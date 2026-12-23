// Removed or changed sources: what cites them is private on the server and in storage, and their ids never come back
// for another text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterForStory } from '../../src/privacy.js';
import { runTask } from '../../src/tasks.js';
import { ingestSource } from '../../src/ingest.js';
import { RequestSchema } from '../../src/schemas.js';
import { buildCharts } from '../../src/charts.js';
import { snapshot } from '../../public/js/persist.js';
import { isStale, withBasis } from '../../public/js/results.js';
import { freeSourceId, takeOut, putBack, retireId } from '../../public/js/undoSource.js';

const source = (id, name, text, isPrivate = false) => ({ id, name, text, private: isPrivate });
const SECRET = 'Zyxtherapy with Dr Quill';
const PUBLIC = source('S1', 'journal.md', '2026-03-01 Shipped the release\n2026-03-02 A second public line');
const PRIVATE = source('S2', 'health.csv', `date,amount,category\n2026-03-05,90,${SECRET}`, true);

/** What the tab holds after analyzing one public and one private source: every kind of result cites the private one. */
function analyzed() {
  const items = [PUBLIC, PRIVATE].flatMap(ingestSource);
  const cites = (...evidenceIds) => ({ evidenceIds });
  return {
    owner: 'u1',
    sessionId: 'abc',
    sources: [{ ...PUBLIC }, { ...PRIVATE }],
    analyzedSources: ['S1', 'S2'],
    sealedSources: [],
    privateEvidenceIds: [],
    insights: [
      { id: 'I1', title: 'Release', ...cites('S1-L1') },
      { id: 'I2', title: SECRET, history: [{ reasoning: SECRET }], ...cites('S1-L1', 'S2-L2') },
      { id: 'I3', title: `Uncited ${SECRET}`, basis: ['S1', 'S2'], ...cites() },
      { id: 'I4', title: `Revised ${SECRET}`, basis: ['S2-L2'], ...cites('S1-L1') },
    ],
    energy: [
      { month: '2026-02', level: 'neutral', reason: 'Quiet', ...cites('S1-L1') },
      { month: '2026-03', level: 'drained', reason: SECRET, ...cites('S2-L2') },
    ],
    events: [
      { id: 'E1', date: '2026-03-01', title: 'Release', ...cites('S1-L1') },
      { id: 'E2', date: '2026-03-02', title: 'Second', ...cites('S1-L2') },
      { id: 'E3', date: '2026-03-05', title: SECRET, ...cites('S2-L2') },
    ],
    links: [
      { from: 'E1', to: 'E2', reason: 'Fine', ...cites('S1-L1') },
      { from: 'E1', to: 'E3', reason: SECRET, ...cites('S1-L1') },
      { from: 'E1', to: 'E2', reason: SECRET, ...cites('S2-L2') },
    ],
    chat: [
      { kind: 'ask', question: 'Release?', answer: 'Yes', ...cites('S1-L1') },
      { kind: 'ask', question: 'Health?', answer: SECRET, ...cites('S2-L2') },
      { kind: 'challenge', reasoning: SECRET, before: SECRET, after: null, basis: ['S2-L2'], ...cites() },
    ],
    plan: { goals: [{ title: SECRET, linkedInsightIds: ['I2'] }], stopDoing: [SECRET], basis: ['S1', 'S2'] },
    evidence: { 'S1-L1': { text: 'Shipped the release' }, 'S2-L2': { text: SECRET } },
    charts: buildCharts(items, '2026'),
  };
}

test('storage: nothing that rests on a removed source is written, whatever kind of result it is', () => {
  const state = analyzed();
  takeOut(state, state.sources[1]);
  const stored = snapshot(state);
  assert.ok(!JSON.stringify(stored).includes('Zyxtherapy'));
  assert.deepEqual(
    [stored.insights, stored.events, stored.links, stored.chat].map((l) => l.length),
    [1, 2, 1, 1],
    'results from the source that is still here are kept',
  );
  assert.deepEqual(
    stored.energy.map((m) => m.level),
    ['neutral', 'drained'],
    'the drawn line stays; only the words and ids go',
  );
  assert.equal(stored.plan, null);
  assert.deepEqual(Object.keys(stored.evidence), ['S1-L1']);
  assert.ok(JSON.stringify(state).includes('Zyxtherapy'), 'the open tab still shows its results');
});

test('storage: the same holds when a public source is removed, or its text is changed', () => {
  const removed = analyzed();
  takeOut(removed, removed.sources[0]);
  assert.ok(!JSON.stringify(snapshot(removed)).includes('Shipped the release'));
  const changed = analyzed();
  retireId(changed, changed.sources[1]);
  changed.sources[1].text = 'organized';
  assert.equal(changed.sources[1].id, 'S3');
  assert.ok(!JSON.stringify(snapshot(changed)).includes('Zyxtherapy'));
});

test('storage: a story goes with a source it was written from, not with one that was private and so never in it', () => {
  const told = { story: { title: 'My year', sections: [{ heading: 'March', body: 'Shipped the release' }] }, storyBasis: ['S1'] };
  const without = (index) => {
    const state = { ...analyzed(), ...told };
    takeOut(state, state.sources[index]);
    return snapshot(state).story;
  };
  assert.equal(snapshot({ ...analyzed(), ...told }).story, told.story);
  assert.equal(without(0), null);
  assert.equal(without(1), told.story);
});

test('storage: results are complete while every source is there, and complete again after Undo', () => {
  const state = analyzed();
  assert.equal(snapshot(state).insights.length, 4);
  const entry = takeOut(state, state.sources[1]);
  assert.equal(putBack(state, entry), true);
  assert.equal(snapshot(state).insights.length, 4);
  assert.equal(isStale(state), false);
});

test('results are stale as soon as the sources are not the ones that were analyzed', () => {
  const state = analyzed();
  assert.equal(isStale(state), false);
  const entry = takeOut(state, state.sources[0]);
  assert.equal(isStale(state), true, 'removed');
  putBack(state, entry);
  state.sources.push(source('S3', 'new.md', 'x'));
  assert.equal(isStale(state), true, 'added');
  assert.equal(isStale({ ...state, analyzedSources: [] }), false, 'nothing analyzed yet');
});

test('a result without citations rests on every source that was read', () => {
  assert.deepEqual(withBasis({ evidenceIds: [] }, ['S1', 'S2']).basis, ['S1', 'S2']);
  assert.equal('basis' in withBasis({ evidenceIds: ['S1-L1'] }, ['S1', 'S2']), false);
});

test('an id is never given to another text: not even when no result refers to it any more', () => {
  const state = analyzed();
  takeOut(state, state.sources[1]);
  takeOut(state, state.sources[0]);
  Object.assign(state, { evidence: {}, charts: null, insights: [], events: [], links: [], energy: [], chat: [], plan: null });
  assert.equal(freeSourceId(state), 'S3');
  const all = Array.from({ length: 999 }, (_, i) => `S${i + 1}`);
  assert.equal(freeSourceId({ sources: [], sealedSources: all }), null, 'used up: refused, never reused');
});

test('story: an insight must rest only on lines that are here and public', () => {
  const journal = { ...PUBLIC };
  const items = ingestSource(journal);
  const ids = (insights, marks = [], sources = [journal]) => filterForStory(items, sources, insights, marks).insights.map((i) => i.id);
  const at = (id, evidenceIds, basis) => ({ id, evidenceIds, basis });
  assert.deepEqual(ids([at('ok', ['S1-L1']), at('gone source', ['S2-L2']), at('gone line', ['S1-L99'])]), ['ok']);
  assert.deepEqual(ids([at('revised', ['S1-L1'], ['S2-L2']), at('uncited', [], ['S1', 'S2'])]), []);
  assert.deepEqual(ids([at('uncited', [], ['S1'])]), ['uncited']);
  assert.deepEqual(ids([at('uncited', [], ['S1'])], ['S1-L2']), [], 'it may rest on the line marked private');
  assert.deepEqual(ids([at('uncited', [])], [], [journal, source('S2', 'p.md', '', true)]), [], 'it may rest on the private source');
});

test('ask, plan and story never see an insight whose source is gone', async () => {
  const seen = {};
  const generate = async (task, ctx) => {
    seen[task] = ctx.insights.map((i) => i.id);
    if (task === 'ask') return { answer: 'a', evidenceIds: [], evidenceSufficiency: 'thin' };
    if (task === 'plan') return { plan: { goals: [], stopDoing: [] } };
    return { title: 't', sections: [] };
  };
  const insight = (id, evidenceIds, basis) => ({
    id,
    type: 'pattern',
    title: id,
    explanation: '',
    evidenceIds,
    confidence: 'low',
    ...(basis && { basis }),
  });
  const insights = [insight('I1', ['S1-L1']), insight('I2', ['S2-L2']), insight('I3', ['S1-L1'], ['S2-L2'])];
  for (const task of ['ask', 'plan', 'story']) {
    const req = RequestSchema.parse({ task, sources: [PUBLIC], insights, question: 'What happened?' });
    await runTask(req, generate);
    assert.deepEqual(seen[task], ['I1'], task);
  }
});
