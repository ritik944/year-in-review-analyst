import { test } from 'node:test';
import assert from 'node:assert/strict';

/** Just enough of a browser's storage for state.js. */
const storage = () => {
  const items = new Map();
  return { items, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), clear: () => items.clear() };
};
Object.assign(globalThis, { sessionStorage: storage(), localStorage: storage() });
const { state, loadState, save, wipeState } = await import('../../public/js/state.js');

test('after sign-out nothing that arrives late is written to storage', () => {
  loadState('u1');
  state.context.push('a note');
  save();
  assert.match([...sessionStorage.items.values()].join(), /a note/);
  wipeState();
  state.context.push('a late answer');
  save();
  assert.equal(sessionStorage.items.size, 0);
});
