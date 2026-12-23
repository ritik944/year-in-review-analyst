import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestSource, monthlyStats, coverage } from '../../src/ingest.js';
import { filterForStory } from '../../src/privacy.js';
import { runTask } from '../../src/tasks.js';
import { groundOutput } from '../../src/grounding.js';
import { splitText } from '../../public/js/textParts.js';
import { baseId, evidenceLabel } from '../../public/js/evidenceId.js';
import { snapshot } from '../../public/js/persist.js';

const sentence = (i) => `Sentence number ${i} talks about the quarter and what happened in it.`;
const long = (n) => Array.from({ length: n }, (_, i) => sentence(i)).join(' ');
const source = (id, text) => ({ id, name: 'j.md', text });

test('splitText cuts at sentence or word ends and keeps every word', () => {
  const text = long(20);
  const parts = splitText(text, 300);
  assert.ok(parts.every((p) => p.length <= 300 && p.endsWith('.')));
  assert.equal(parts.join(' '), text);
  const words = 'word '.repeat(200).trim();
  assert.equal(splitText(words, 300).join(' '), words);
  assert.deepEqual(
    splitText('x'.repeat(650), 300).map((p) => p.length),
    [300, 300, 50],
  );
});

test('a long entry becomes parts with unique ids of the S1-L1 shape, later parts marked cont', () => {
  const items = ingestSource(source('S1', `## 2026-03-01\n${long(10)}`));
  assert.ok(items.length > 1 && items.length <= 5);
  assert.equal(items[0].id, 'S1-L1');
  assert.equal(items[0].cont, undefined);
  for (const it of items) assert.match(it.id, /^S\d{1,2}-L\d+$/);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.ok(items.slice(1).every((i) => i.cont === true && i.date === '2026-03-01' && baseId(i.id) === 'S1-L1'));
  assert.ok(items.every((i) => !i.truncated));
  assert.equal(evidenceLabel(items[1].id), 'S1-L1, part 2');
});

test('at most 5 parts; the cap is flagged once per entry', () => {
  const items = ingestSource(source('S1', `## 2026-03-01\n${long(40)}\n## 2026-04-01\nshort`));
  assert.equal(items.filter((i) => i.month === '2026-03').length, 5);
  assert.equal(items.filter((i) => i.truncated).length, 1);
});

test('counts skip continuation parts', () => {
  const items = ingestSource(source('S1', `## 2026-03-01\n${long(10)}`));
  assert.equal(monthlyStats(items)['2026-03'].entries, 1);
  assert.equal(coverage(items)[2].items, 1);
});

test('the analyze response says which sources were shortened', async () => {
  const generate = async () => ({ insights: [], monthlyEnergy: [], events: [], links: [], plan: { goals: [], stopDoing: [] } });
  const sources = [
    { ...source('S1', `## 2026-03-01\n${long(40)}\n## 2026-04-01\n${long(40)}`), private: false },
    { ...source('S2', '## 2026-03-02\nshort'), private: false },
  ];
  const out = await runTask({ task: 'analyze', reviewType: 'personal', context: [], sources }, generate);
  assert.deepEqual(out.shortened, [{ sourceId: 'S1', entries: 2 }]);
});

test('marking any part private covers every part of the entry, on the server and in storage', () => {
  const items = ingestSource(source('S1', `## 2026-03-01\n${long(10)}\n## 2026-04-01\nshort`));
  const safe = filterForStory(items, [{ id: 'S1', private: false }], [{ id: 'I1', evidenceIds: ['S1-L1'] }], [items[1].id]);
  assert.deepEqual(
    safe.items.map((i) => i.month),
    ['2026-04'],
  );
  assert.equal(safe.insights.length, 0);

  const evidence = Object.fromEntries(items.map((i) => [i.id, { text: i.text }]));
  const stored = snapshot({ sources: [source('S1', '')], evidence, privateEvidenceIds: [items[1].id] });
  assert.deepEqual(Object.keys(stored.evidence), [items.at(-1).id]);
});

test('a private source hides every part', () => {
  const items = ingestSource(source('S2', `## 2026-03-01\n${long(10)}`));
  const safe = filterForStory(items, [{ id: 'S2', private: true }], []);
  assert.equal(safe.items.length, 0);
  assert.equal(safe.privateItems.length, items.length);
});

test('two parts of one entry are one piece of evidence', () => {
  const ids = ['S1-L1', 'S1-L1000001'];
  const out = groundOutput('ask', { evidenceIds: ids, evidenceSufficiency: 'sufficient' }, new Set(ids));
  assert.equal(out.evidenceSufficiency, 'thin');
  assert.equal(groundOutput('challenge', { revisedInsight: { evidenceIds: ids } }, new Set(ids)).revisedInsight.confidence, 'low');
});
