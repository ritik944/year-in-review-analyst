import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directRole, chains } from '../../public/js/lineageGraph.js';

const links = [
  { from: 'E1', to: 'E2' },
  { from: 'E2', to: 'E3' },
  { from: 'E2', to: 'E4' },
  { from: 'E5', to: 'E4' },
];

test('directRole labels only direct causes and effects', () => {
  assert.equal(directRole('E1', 'E2', links), 'Led to this');
  assert.equal(directRole('E3', 'E2', links), 'Came from this');
  assert.equal(directRole('E5', 'E2', links), '');
  assert.equal(directRole('E1', 'E3', links), '', 'indirect causes are not labelled');
  assert.equal(directRole('E2', 'E2', links), '');
  assert.equal(directRole('E1', null, links), '');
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
