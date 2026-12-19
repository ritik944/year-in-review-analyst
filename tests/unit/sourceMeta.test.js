import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countItems, iconForSource, SOURCE_KINDS } from '../../public/js/sourceMeta.js';
import { smoothPath } from '../../public/js/chartPath.js';

test('countItems: events in .ics, data rows in .csv, dated lines in text', () => {
  assert.equal(countItems('c.ics', 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT\nBEGIN:VEVENT\nEND:VEVENT'), 2);
  assert.equal(countItems('e.csv', 'date,amount\n2026-01-01,5\n2026-01-02,6\n'), 2);
  assert.equal(countItems('j.md', '## 2026-01-01\nhello\n## 2026-02-01\nworld'), 2);
  assert.equal(countItems('n.txt', 'a\nb'), 2);
});

test('iconForSource picks by extension/name; five input kinds exist', () => {
  assert.equal(iconForSource('x.ics'), 'calendar');
  assert.equal(iconForSource('x.csv'), 'table');
  assert.equal(iconForSource('team-retro.md'), 'users');
  assert.equal(SOURCE_KINDS.length, 5);
});

test('smoothPath: empty, single point, and curve through each point', () => {
  assert.equal(smoothPath([]), '');
  assert.equal(smoothPath([{ x: 1, y: 2 }]), 'M1 2');
  const d = smoothPath([
    { x: 0, y: 0 },
    { x: 10, y: 10 },
    { x: 20, y: 0 },
  ]);
  assert.match(d, /^M0 0 C.* 10 10 C.* 20 0$/);
});
