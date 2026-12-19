import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkCurve, lineageOf, chains } from '../../public/js/lineageGraph.js';

const links = [
  { from: 'E1', to: 'E2' },
  { from: 'E2', to: 'E3' },
  { from: 'E2', to: 'E4' },
  { from: 'E5', to: 'E4' },
];

test('linkCurve: facing edges across columns, outer-edge bulge within a column', () => {
  const left = { x: 0, y: 0, w: 200, h: 60 };
  const right = { x: 400, y: 100, w: 200, h: 60 };
  const across = linkCurve(left, right);
  assert.ok(across.d.startsWith('M200 30'));
  assert.deepEqual(across.end, { x: 400, y: 130 });
  assert.ok(across.tangent.x > 0.9);
  const below = { x: 0, y: 200, w: 200, h: 60 };
  const same = linkCurve(left, below, 1);
  assert.ok(same.d.startsWith('M200 30'));
  assert.deepEqual(same.end, { x: 200, y: 230 });
  assert.ok(same.tangent.x < -0.9, 'arrives pointing back at the card');
});

test('lineageOf returns all ancestors and descendants, not siblings', () => {
  const { nodes, edges } = lineageOf('E2', links);
  assert.deepEqual([...nodes].sort(), ['E1', 'E2', 'E3', 'E4']);
  assert.equal(edges.size, 3);
});

test('chains runs root to leaf and survives cycles', () => {
  assert.deepEqual(
    chains(links).map((c) => c.join('')),
    ['E1E2E3', 'E1E2E4', 'E5E4'],
  );
  assert.deepEqual(
    chains([
      { from: 'A', to: 'B' },
      { from: 'B', to: 'A' },
    ]),
    [],
  );
});
