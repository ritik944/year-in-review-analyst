import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewedYear, planLabel } from '../../public/js/years.js';
import { userBlocks } from '../../src/prompts.js';
import { generate } from '../../src/llm/fake.js';

const coverage = (year, items) => Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, items }));
const ctx = (year, items = 2) => ({ items: [], stats: {}, insights: [], coverage: coverage(year, items) });

test('the reviewed year comes from dated entries only', () => {
  assert.equal(reviewedYear(coverage(2025, 1)), 2025);
  assert.equal(reviewedYear(coverage(2025, 0)), null);
  assert.equal(reviewedYear([]), null);
  assert.equal(planLabel(coverage(2025, 1)), 'Plan 2026');
  assert.equal(planLabel([]), 'Plan next year');
});

test('prompts and the fake model take both years from the data', async () => {
  const text = (task, c) => userBlocks(task, c)[1].text;
  assert.match(text('plan', ctx(2031)), /2032 plan/);
  assert.match(text('story', ctx(2031)), /year under review is 2031/);
  assert.doesNotMatch(text('plan', ctx(2031, 0)), /20\d\d/);
  const story = await generate('story', ctx(2031));
  assert.equal(story.title, 'My 2031 in review');
  assert.match(story.sections.at(-1).body, /^In 2032:/);
  assert.equal((await generate('story', ctx(2031, 0))).title, 'My year in review');
});
