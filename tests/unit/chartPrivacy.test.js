import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCharts } from '../../src/charts.js';
import { ingestSource } from '../../src/ingest.js';
import { snapshot } from '../../public/js/persist.js';
import { freeSourceId } from '../../public/js/undoSource.js';

const csv = (id, text) => ingestSource({ id, name: `${id}.csv`, text });
const items = [
  ...csv('S1', 'date,amount,category\n2026-01-05,900,Zyxtherapy\n2026-01-06,5,Food'),
  ...csv('S2', 'date,amount,category\n2026-01-07,7,Food\n2026-01-08,3,Qqclinic'),
];
const state = (extra) => ({
  sources: [
    { id: 'S1', private: true, text: 'x' },
    { id: 'S2', private: false, text: 'y' },
  ],
  evidence: {},
  privateEvidenceIds: [],
  charts: buildCharts(items, '2026'),
  ...extra,
});

test('a category named only by private rows is not stored', () => {
  const stored = JSON.stringify(snapshot(state()));
  assert.ok(!stored.includes('Zyxtherapy'));
  assert.ok(stored.includes('Food') && stored.includes('Qqclinic'), 'names public rows share are kept');
  assert.ok(!JSON.stringify(snapshot(state({ privateEvidenceIds: ['S2-L3'] }))).includes('Qqclinic'), 'private line');
  assert.equal(state().charts.spend.series[0].name, 'Zyxtherapy', 'the on-screen copy is untouched');
});

test('a new source never takes an id that private flags or the analysis still refer to', () => {
  const empty = { sources: [], evidence: {}, privateEvidenceIds: [], charts: null, sealedSources: [] };
  assert.equal(freeSourceId(empty), 'S1');
  assert.equal(freeSourceId({ ...empty, privateEvidenceIds: ['S1-L2'], evidence: { 'S2-L1': {} } }), 'S3');
  assert.equal(freeSourceId({ ...empty, sealedSources: ['S1', 'S2'] }), 'S3');
});
