import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECORD_FIELDS } from '../../public/js/vault.js';
import { vaultStore, StoreError } from '../../public/js/vaultStore.js';

const record = Object.fromEntries(RECORD_FIELDS.map((f) => [f, `${f}-new`]));
const OFFLINE = { code: '', message: 'Failed to fetch' };

/** A client that answers the queries in turn. */
function clientOf(...replies) {
  const chain = { maybeSingle: async () => ({ data: null, error: null, ...replies.shift() }) };
  for (const name of ['select', 'insert', 'upsert', 'update', 'eq']) chain[name] = () => chain;
  return /** @type {any} */ ({ from: () => chain });
}
const write = (basedOn, ...replies) => vaultStore(clientOf(...replies), 'u1').write(record, basedOn);

test('a write whose answer was lost, or that the browser sent twice, counts as saved', async () => {
  const mine = { ...record, updated_at: 't2' };
  assert.equal(await write('t1', { error: OFFLINE }, { data: mine }), mine); // connection dropped after the write
  assert.equal(await write('t1', { data: null }, { data: mine }), mine); // resent: updated_at no longer matches
  assert.equal(await write(null, { error: { code: '23505' } }, { data: mine }), mine); // resent insert
});

test('a copy from elsewhere is reported, and other failures are errors', async () => {
  const theirs = { ...record, data_iv: 'other', updated_at: 't2' };
  assert.equal(await write('t1', { data: null }, { data: theirs }), null);
  assert.equal(await write(null, { error: { code: '23505' } }, { data: theirs }), null);
  assert.equal(await write('t1', { data: null }, { data: null }), null); // deleted elsewhere
  await assert.rejects(write('t1', { error: OFFLINE }, { data: theirs }), StoreError);
  await assert.rejects(write('t1', { error: OFFLINE }, { error: OFFLINE }), StoreError);
  await assert.rejects(write(null, { error: { code: '42P01' } }, { error: { code: '42P01' } }), /table is missing/);
  await assert.rejects(write('t1', { error: { code: 'PGRST301' } }, { error: { code: 'PGRST301' } }), /sign-in has expired/);
});
