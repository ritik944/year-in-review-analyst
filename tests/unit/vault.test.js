import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ITERATIONS,
  MAX_ITERATIONS,
  MAX_PLAINTEXT_BYTES,
  RECORD_FIELDS,
  VaultError,
  changePassphrase,
  createVault,
  openWithPassphrase,
  openWithRecovery,
  sealYear,
} from '../../public/js/vault.js';

const fast = { testIterations: 1000 };
const PASS = 'correct horse battery';
const TEXT = JSON.stringify({ owner: 'u1', note: 'Private line: ünïcode 🌊' });
const make = () => createVault('u1', PASS, TEXT, fast);
const isUnlockError = (e) => e instanceof VaultError && e.code === 'UNLOCK';

/** Change one byte of a base64 field. */
function flip(value) {
  const bytes = Buffer.from(value, 'base64');
  bytes[0] ^= 1;
  return bytes.toString('base64');
}

test('round trip with the passphrase; the record holds no readable text and the key is not extractable', async () => {
  const { record, key, code } = await make();
  assert.deepEqual(Object.keys(record).sort(), [...RECORD_FIELDS].sort());
  assert.ok(!JSON.stringify(record).includes('Private line'));
  assert.ok(!JSON.stringify(record).includes(code));
  assert.equal(key.extractable, false);
  const opened = await openWithPassphrase('u1', record, PASS, fast);
  assert.equal(opened.text, TEXT);
  assert.equal(opened.key.extractable, false);
});

test('a wrong passphrase and tampered data give the same error', async () => {
  const { record } = await make();
  const wrong = await openWithPassphrase('u1', record, 'correct horse batterz', fast).catch((e) => e);
  const tampered = await openWithPassphrase('u1', { ...record, ciphertext: flip(record.ciphertext) }, PASS, fast).catch((e) => e);
  assert.ok(isUnlockError(wrong) && isUnlockError(tampered));
  assert.equal(wrong.message, tampered.message);
});

test('every tampered field is rejected by the path that reads it', async () => {
  const { record, code } = await make();
  const byPass = ['pass_salt', 'pass_iv', 'pass_key', 'data_iv', 'ciphertext'];
  const byCode = ['recovery_salt', 'recovery_iv', 'recovery_key', 'data_iv', 'ciphertext'];
  for (const f of byPass) await assert.rejects(openWithPassphrase('u1', { ...record, [f]: flip(record[f]) }, PASS, fast), isUnlockError, f);
  for (const f of byCode) await assert.rejects(openWithRecovery('u1', { ...record, [f]: flip(record[f]) }, code, fast), isUnlockError, f);
  for (const bad of [{ version: 2 }, { iterations: 1001 }, { iterations: '1000' }])
    await assert.rejects(openWithPassphrase('u1', { ...record, ...bad }, PASS, fast), isUnlockError, JSON.stringify(bad));
});

test('the two wrapped keys cannot be swapped, and another user cannot open the record', async () => {
  const { record, code } = await make();
  const swapped = { ...record, pass_salt: record.recovery_salt, pass_iv: record.recovery_iv, pass_key: record.recovery_key };
  await assert.rejects(openWithPassphrase('u1', swapped, PASS, fast), isUnlockError);
  await assert.rejects(openWithPassphrase('u2', record, PASS, fast), isUnlockError);
  await assert.rejects(openWithRecovery('u2', record, code, fast), isUnlockError);
});

test('recovery code: at least 128 bits, grouped, forgiving about case, spaces and look-alikes', async () => {
  const { record, code } = await make();
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/); // 32 base32 characters = 160 bits
  assert.notEqual(code, (await make()).code);
  const sloppy = ` ${code.toLowerCase().replace(/-/g, '  ').replace(/0/g, 'o').replace(/1/g, 'l')} `;
  assert.equal((await openWithRecovery('u1', record, sloppy, fast)).text, TEXT);
  assert.equal((await openWithRecovery('u1', record, code.replace(/1/g, 'I').replace(/0/g, 'O'), fast)).text, TEXT);
  const other = code[0] === 'A' ? `B${code.slice(1)}` : `A${code.slice(1)}`;
  for (const bad of [other, code.slice(0, -1), '', 'UUUU']) await assert.rejects(openWithRecovery('u1', record, bad, fast), isUnlockError);
});

test('saving again uses a fresh IV and leaves the wrapped keys alone', async () => {
  const { record, key, code } = await make();
  const a = await sealYear('u1', record, key, 'second');
  const b = await sealYear('u1', record, key, 'second');
  assert.notEqual(a.data_iv, record.data_iv);
  assert.notEqual(a.data_iv, b.data_iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.equal(a.pass_key, record.pass_key);
  assert.equal((await openWithPassphrase('u1', a, PASS, fast)).text, 'second');
  assert.equal((await openWithRecovery('u1', a, code, fast)).text, 'second');
});

test('changing the passphrase re-wraps the key: old one stops working, data and recovery code stay', async () => {
  const { record, code } = await make();
  const next = await changePassphrase('u1', record, PASS, 'a brand new passphrase', fast);
  assert.equal(next.ciphertext, record.ciphertext);
  assert.equal(next.recovery_key, record.recovery_key);
  assert.notEqual(next.pass_salt, record.pass_salt);
  await assert.rejects(openWithPassphrase('u1', next, PASS, fast), isUnlockError);
  assert.equal((await openWithPassphrase('u1', next, 'a brand new passphrase', fast)).text, TEXT);
  assert.equal((await openWithRecovery('u1', next, code, fast)).text, TEXT);
  await assert.rejects(changePassphrase('u1', record, 'not the passphrase', 'a brand new passphrase', fast), isUnlockError);
});

test('limits: short passphrase, oversized data, and stored values outside the bounds', async () => {
  await assert.rejects(createVault('u1', 'elevenchars', TEXT, fast), { code: 'PASSPHRASE' });
  await assert.rejects(createVault('', PASS, TEXT, fast), VaultError);
  await assert.rejects(createVault('u1', PASS, 'x'.repeat(MAX_PLAINTEXT_BYTES + 1), fast), { code: 'TOO_LARGE' });
  const { record, key } = await make();
  await assert.rejects(changePassphrase('u1', record, PASS, 'short', fast), { code: 'PASSPHRASE' });
  await assert.rejects(sealYear('u1', record, key, 'é'.repeat(MAX_PLAINTEXT_BYTES)), { code: 'TOO_LARGE' });
  const bad = [
    { iterations: 1 },
    { iterations: MAX_ITERATIONS + 1 },
    { pass_salt: 'AAAA' },
    { data_iv: '' },
    { ciphertext: 'A'.repeat(6_000_000) },
    { ciphertext: '!!!!' },
    { pass_key: null },
  ];
  for (const change of bad) await assert.rejects(openWithPassphrase('u1', { ...record, ...change }, PASS, fast), isUnlockError);
  // Without the test option, a row that asks for a cheap derivation is refused.
  await assert.rejects(openWithPassphrase('u1', record, PASS), isUnlockError);
});

test('production uses 600,000 rounds, and the test option is ignored in a browser', async () => {
  assert.equal(ITERATIONS, 600_000);
  globalThis.window = /** @type {any} */ ({});
  try {
    const { record } = await createVault('u1', PASS, TEXT, fast);
    assert.equal(record.iterations, ITERATIONS);
  } finally {
    delete globalThis.window;
  }
});
