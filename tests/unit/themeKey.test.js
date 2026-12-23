import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, wipeState } from '../../public/js/state.js';

const fakeStorage = (entries) => {
  const map = new Map(entries);
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    clear: () => map.clear(),
    keys: () => [...map.keys()],
  };
};

test('loading and wiping state keep only the theme choice in localStorage', () => {
  globalThis.localStorage = fakeStorage([
    ['yearline-theme', 'dark'],
    ['yir-old', 'private'],
  ]);
  globalThis.sessionStorage = fakeStorage([['yir-state-v4', '{}']]);
  loadState('u');
  assert.deepEqual(globalThis.localStorage.keys(), ['yearline-theme']);
  wipeState();
  assert.deepEqual(globalThis.localStorage.keys(), ['yearline-theme']);
  assert.deepEqual(globalThis.sessionStorage.keys(), []);
});
