import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestSource } from '../../src/ingest.js';
import { groundOutput } from '../../src/grounding.js';
import { userBlocks } from '../../src/prompts.js';
import { EventSchema } from '../../src/schemas.js';
import { runTask } from '../../src/tasks.js';
import { dayPosition } from '../../public/js/wave.js';
import { buildYear } from '../../public/js/yearModel.js';
import { shortDate, fullDate, eventDate } from '../../public/js/render/yearParts.js';

const items = ingestSource({ id: 'S1', name: 'n.md', text: '## March 2026\nVendor review\n## 2026-04-02\nShipped' });
const analysis = (events) => ({ insights: [], monthlyEnergy: [], events, links: [], plan: { goals: [], stopDoing: [] } });

test('month-only items keep a month with no date, and the prompt shows the month', () => {
  assert.equal(items[0].date, null);
  assert.equal(items[0].month, '2026-03');
  const [block] = userBlocks('analyze', { items, stats: {} });
  assert.match(block.text, /\[S1-L1\] 2026-03 \| Vendor review/);
});

test('an event resting only on month-only evidence loses the invented day', () => {
  const event = (id, evidenceIds, date) => ({ id, date, title: id, kind: 'milestone', evidenceIds });
  const valid = new Set(items.map((i) => i.id));
  const out = groundOutput(
    'analyze',
    analysis([event('E1', ['S1-L1'], '2026-05-15'), event('E2', ['S1-L1', 'S1-L3'], '2026-04-02')]),
    valid,
    new Set(),
    items,
  );
  assert.deepEqual(
    out.events.map((e) => e.date),
    ['2026-03', '2026-04-02'],
  );
  assert.ok(EventSchema.safeParse(event('E1', [], '2026-03')).success);
});

test('an event resting only on undated lines is marked as a guess', () => {
  const undated = ingestSource({ id: 'S1', name: 'n.md', text: 'Had a rough patch' });
  const event = { id: 'E1', date: '2026-05-15', title: 't', kind: 'low', evidenceIds: ['S1-L1'] };
  const [out] = groundOutput('analyze', analysis([event]), new Set(['S1-L1']), new Set(), undated).events;
  assert.equal(out.guessed, true);
  assert.equal(eventDate(out, '2026'), 'about 15 May');
  assert.equal(eventDate(event, '2026'), '15 May');
});

test('runTask applies it, and cited evidence carries the month', async () => {
  const generate = async () => analysis([{ date: '2026-03-01', title: 't', kind: 'low', evidenceIds: ['S1-L1'] }]);
  const sources = [{ id: 'S1', name: 'n.md', text: '## March 2026\nVendor review', private: false }];
  const out = await runTask({ task: 'analyze', reviewType: 'personal', context: [], sources }, generate);
  assert.equal(out.events[0].date, '2026-03');
  assert.deepEqual(out.evidence['S1-L1'], { date: null, month: '2026-03', text: 'Vendor review' });
});

test('the yearline places a month-only event mid-month and labels it "Mar 2026"', () => {
  assert.equal(dayPosition('2026-03'), 2.5);
  const model = buildYear([], [], [{ id: 'E1', date: '2026-03', title: 't', kind: 'low', evidenceIds: [] }]);
  assert.equal(model.months[2].events.length, 1);
  assert.equal(shortDate('2026-03', '2026'), 'Mar 2026');
  assert.equal(fullDate('2026-03'), 'Mar 2026');
  assert.equal(fullDate('2026-03-05'), '5 Mar 2026');
});
