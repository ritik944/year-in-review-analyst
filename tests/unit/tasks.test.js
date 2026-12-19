import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTask } from '../../src/tasks.js';
import { generate } from '../../src/llm/fake.js';

const text =
  '## 2026-03-04\nShipped it, proud.\n\n## 2026-03-09\nGot a role change and a promotion.\n\n## 2026-03-20\nLate night, exhausted.';

test('analyze returns 12 monthly stat rows (zeros when empty) and grounded events', async () => {
  const out = await runTask(
    { task: 'analyze', reviewType: 'personal', context: [], sources: [{ id: 'S1', name: 'j.md', text, private: false }] },
    generate,
  );
  assert.equal(out.stats.length, 12);
  assert.deepEqual(Object.keys(out.stats[0]), ['month', 'journalEntries', 'meetingHours', 'spend']);
  assert.equal(out.stats[2].journalEntries, 3);
  assert.equal(out.stats[0].journalEntries, 0);
  assert.ok(out.events.length >= 1);
  assert.ok(out.events.every((e) => e.evidenceIds.every((id) => id in out.evidence)));
});
