/**
 * Encryption for the saved year: WebCrypto only, no DOM and no storage, so it runs under node:test.
 *
 * A random AES-256-GCM data key encrypts the year. That key is stored only in wrapped (encrypted) form, twice:
 * under a key derived from the passphrase and under a key derived from a random recovery code.
 * Nothing here logs, stores or returns a secret except the recovery code, once, from createVault.
 */

export const VERSION = 1;
/** PBKDF2-SHA-256, the OWASP figure for it. Also the least a stored row may ask for: to raise it, keep 600,000 as the minimum. */
export const ITERATIONS = 600_000;
export const MAX_ITERATIONS = 2_000_000; // a tampered row must not be able to hang the browser
export const MIN_PASSPHRASE = 12;
export const MAX_PLAINTEXT_BYTES = 4 * 1024 * 1024; // the database size check matches this

const SALT_BYTES = 16;
const IV_BYTES = 12; // the GCM standard size; random for every encryption
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const CODE_BYTES = 20; // 160 bits, which is exactly 32 base32 characters
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O or U

/** Stored sizes of the fixed-length fields; the ciphertext is checked separately. */
const SIZES = {
  pass_salt: SALT_BYTES,
  pass_iv: IV_BYTES,
  pass_key: KEY_BYTES + TAG_BYTES,
  recovery_salt: SALT_BYTES,
  recovery_iv: IV_BYTES,
  recovery_key: KEY_BYTES + TAG_BYTES,
  data_iv: IV_BYTES,
};
/** The columns of a stored vault that this module writes. */
export const RECORD_FIELDS = ['version', 'iterations', ...Object.keys(SIZES), 'ciphertext'];

export class VaultError extends Error {
  /** @param {'UNLOCK'|'PASSPHRASE'|'TOO_LARGE'} code @param {string} message safe to show */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** One error for a wrong secret and for damaged or altered data, so neither can be told apart. */
export const unlockError = () => new VaultError('UNLOCK', "That didn't unlock your saved year. Check what you typed and try again.");

const encode = (s) => new TextEncoder().encode(s);
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(s) {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    throw unlockError();
  }
}
const base64Length = (bytes) => Math.ceil(bytes / 3) * 4;

/**
 * The work factor. Tests may lower it, but only outside a browser, so no page can do so by accident.
 * @param {{testIterations?: number}} [opts]
 */
const rounds = (opts) => (typeof window === 'undefined' && opts?.testIterations) || ITERATIONS;

/** Authenticated data: ties each ciphertext to one user, one format version and one purpose. */
const boundTo = (userId, purpose) => ({ name: 'AES-GCM', additionalData: encode(JSON.stringify(['yearline', VERSION, userId, purpose])) });

async function encrypt(key, userId, purpose, bytes) {
  const iv = random(IV_BYTES);
  const out = await crypto.subtle.encrypt({ ...boundTo(userId, purpose), iv }, key, bytes);
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(out)) };
}

const decrypt = async (key, userId, purpose, iv, data) =>
  new Uint8Array(await crypto.subtle.decrypt({ ...boundTo(userId, purpose), iv }, key, data));

const aesKey = (algorithm, material) =>
  crypto.subtle.deriveKey(algorithm, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

/** Passphrases are guessable, so they get the slow derivation. NFKC: the same text from any keyboard. */
async function passphraseKey(passphrase, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return aesKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material);
}

/** The recovery code is already 160 random bits, so a fast, standard HKDF is enough. */
async function recoveryKey(secret, salt) {
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return aesKey({ name: 'HKDF', hash: 'SHA-256', salt, info: encode('yearline recovery') }, material);
}

/** The data key as kept in memory: usable, but its bytes cannot be read back. */
const dataKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

function formatCode(bytes) {
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < 32; i++, bits >>= 5n) out = ALPHABET[Number(bits & 31n)] + out;
  return out.match(/.{4}/g).join('-');
}

/** Read a typed recovery code, forgiving case, spacing, dashes and O/0, I/L/1. */
function parseCode(text) {
  const clean = String(text)
    .toUpperCase()
    .replace(/[\s\-\u2010-\u2015_.]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (clean.length !== 32 || [...clean].some((c) => !ALPHABET.includes(c))) throw unlockError();
  let bits = 0n;
  for (const c of clean) bits = (bits << 5n) | BigInt(ALPHABET.indexOf(c));
  const bytes = new Uint8Array(CODE_BYTES);
  for (let i = CODE_BYTES - 1; i >= 0; i--, bits >>= 8n) bytes[i] = Number(bits & 255n);
  return bytes;
}

function checkPassphrase(passphrase) {
  if ([...passphrase].length < MIN_PASSPHRASE) throw new VaultError('PASSPHRASE', `Use at least ${MIN_PASSPHRASE} characters.`);
}

function plainBytes(text) {
  const bytes = encode(text);
  if (bytes.length > MAX_PLAINTEXT_BYTES)
    throw new VaultError('TOO_LARGE', 'This year is too large to save. Remove a source and try again.');
  return bytes;
}

/** Check a stored row before doing any work with it: exact sizes, known version, bounded rounds. */
function read(record, opts) {
  const { version, iterations, ciphertext } = record ?? {};
  const sized = Object.entries(SIZES).every(([f, n]) => typeof record?.[f] === 'string' && record[f].length === base64Length(n));
  const okData = typeof ciphertext === 'string' && ciphertext.length <= base64Length(MAX_PLAINTEXT_BYTES + TAG_BYTES);
  const okRounds = Number.isInteger(iterations) && iterations >= rounds(opts) && iterations <= MAX_ITERATIONS;
  if (version !== VERSION || !sized || !okData || !okRounds) throw unlockError();
  const bytes = Object.fromEntries([...Object.keys(SIZES), 'ciphertext'].map((f) => [f, fromBase64(record[f])]));
  if (Object.entries(SIZES).some(([f, n]) => bytes[f].length !== n)) throw unlockError();
  return { ...bytes, iterations };
}

/** Run a decryption step; every failure looks the same from outside. */
async function guarded(step) {
  try {
    return await step();
  } catch {
    throw unlockError();
  }
}

async function wrapForPassphrase(userId, passphrase, raw, opts) {
  const salt = random(SALT_BYTES);
  const iterations = rounds(opts);
  const wrapped = await encrypt(await passphraseKey(passphrase, salt, iterations), userId, 'passphrase-key', raw);
  return { iterations, pass_salt: toBase64(salt), pass_iv: wrapped.iv, pass_key: wrapped.data };
}

const unwrapWithPassphrase = async (userId, r, passphrase) =>
  decrypt(await passphraseKey(passphrase, r.pass_salt, r.iterations), userId, 'passphrase-key', r.pass_iv, r.pass_key);

const openData = async (userId, r, key) =>
  new TextDecoder('utf-8', { fatal: true }).decode(await decrypt(key, userId, 'data', r.data_iv, r.ciphertext));

/**
 * Encrypt the year again with the key already in memory. The wrapped keys do not change.
 * @returns {Promise<Object>} a new record
 */
export async function sealYear(userId, record, key, text) {
  const sealed = await encrypt(key, userId, 'data', plainBytes(text));
  return { ...Object.fromEntries(RECORD_FIELDS.map((f) => [f, record[f]])), data_iv: sealed.iv, ciphertext: sealed.data };
}

/**
 * Set up a vault with a new data key and a new recovery code.
 * @returns {Promise<{record: Object, key: CryptoKey, code: string}>} `code` is never stored: show it once
 */
export async function createVault(userId, passphrase, text, opts) {
  if (!userId) throw unlockError();
  checkPassphrase(passphrase);
  plainBytes(text);
  const raw = random(KEY_BYTES);
  const secret = random(CODE_BYTES);
  const salt = random(SALT_BYTES);
  const recovery = await encrypt(await recoveryKey(secret, salt), userId, 'recovery-key', raw);
  const wraps = {
    version: VERSION,
    ...(await wrapForPassphrase(userId, passphrase, raw, opts)),
    recovery_salt: toBase64(salt),
    recovery_iv: recovery.iv,
    recovery_key: recovery.data,
  };
  const key = await dataKey(raw);
  raw.fill(0);
  return { record: await sealYear(userId, wraps, key, text), key, code: formatCode(secret) };
}

/** @returns {Promise<{text: string, key: CryptoKey}>} */
export async function openWithPassphrase(userId, record, passphrase, opts) {
  const r = read(record, opts);
  return guarded(async () => {
    const raw = await unwrapWithPassphrase(userId, r, passphrase);
    const key = await dataKey(raw);
    raw.fill(0);
    return { text: await openData(userId, r, key), key };
  });
}

/**
 * Open with the recovery code. No key is returned: the caller must set up a new vault (createVault),
 * which gives a new passphrase, a new code and a new data key.
 * @returns {Promise<{text: string}>}
 */
export async function openWithRecovery(userId, record, code, opts) {
  const r = read(record, opts);
  const secret = parseCode(code);
  return guarded(async () => {
    const kek = await recoveryKey(secret, r.recovery_salt);
    const raw = await decrypt(kek, userId, 'recovery-key', r.recovery_iv, r.recovery_key);
    const key = await dataKey(raw);
    raw.fill(0);
    return { text: await openData(userId, r, key) };
  });
}

/** Wrap the same data key under a new passphrase. The data and the recovery code stay as they are. */
export async function changePassphrase(userId, record, current, next, opts) {
  checkPassphrase(next);
  const r = read(record, opts);
  const raw = await guarded(() => unwrapWithPassphrase(userId, r, current));
  const wrap = await wrapForPassphrase(userId, next, raw, opts);
  raw.fill(0);
  return { ...Object.fromEntries(RECORD_FIELDS.map((f) => [f, record[f]])), ...wrap };
}
