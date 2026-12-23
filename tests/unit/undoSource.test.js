import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeOut, putBack, retireId } from '../../public/js/undoSource.js';

const source = (id, extra = {}) => ({ id, name: `${id}.md`, text: `text ${id}`, private: false, ...extra });
const make = () => ({ sources: [source('S1'), source('S2', { private: true }), source('S3')], sealedSources: [], sessionId: 'abc' });

test('undo puts a removed source back at its place with its text and private flag', () => {
  const state = make();
  const entry = takeOut(state, state.sources[1]);
  assert.deepEqual(
    state.sources.map((s) => s.id),
    ['S1', 'S3'],
  );
  assert.deepEqual(state.sealedSources, ['S2'], 'its lines stay out of storage while it is gone');
  assert.equal(state.sessionId, null);
  assert.equal(putBack(state, entry), true);
  assert.deepEqual(state.sources[1], source('S2', { private: true }));
  assert.deepEqual(state.sealedSources, []);
});

test('a changed text gets a new id, and undoing the change gives the old one back', () => {
  const state = make();
  const [first] = state.sources;
  assert.equal(retireId(state, first), true);
  assert.equal(first.id, 'S4');
  assert.deepEqual(state.sealedSources, ['S1']);
  assert.equal(state.sessionId, null);
  retireId(state, first);
  assert.equal(first.id, 'S5');
  retireId(state, first, 'S1');
  assert.equal(first.id, 'S1');
  assert.deepEqual(state.sealedSources, ['S4', 'S5'], 'the ids of the texts in between stay used');
});

test('undo refuses when the list is already full', () => {
  const state = make();
  const entry = takeOut(state, state.sources[0]);
  state.sources.push(source('S1'), source('S4'), source('S5'));
  assert.equal(putBack(state, entry), false);
  assert.equal(state.sources.length, 5);
});
