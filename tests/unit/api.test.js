import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { callAI, setSession } from '../../public/js/api.js';
import { state } from '../../public/js/state.js';

const realFetch = globalThis.fetch;
/** Request bodies sent by callAI. */
let sent;

/** Stub fetch with queued responses: [status, body]. */
function respond(...replies) {
  sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    const [status, body] = replies.shift();
    return new Response(JSON.stringify(body), { status });
  };
}
const expired = [409, { error: { code: 'SESSION_EXPIRED', message: 'expired' } }];

beforeEach(() => {
  setSession({ access_token: 'a.b.c' });
  Object.assign(state, {
    sessionId: null,
    sources: [
      { id: 'S1', name: 'a.md', text: 'x', private: false },
      { id: 'S2', name: 'b.md', text: '', private: true },
    ],
    evidence: {},
  });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('analyze sends the sources and remembers the returned sessionId', async () => {
  respond([200, { insights: [], sessionId: 'sid-1', evidence: { 'S1-L1': { text: 'x' } } }]);
  await callAI('analyze');
  assert.deepEqual(sent[0].sources, state.sources);
  assert.equal(state.sessionId, 'sid-1');
  assert.deepEqual(state.evidence, { 'S1-L1': { text: 'x' } });
});

test('follow-ups send the sessionId and current private source ids instead of the sources', async () => {
  state.sessionId = 'sid-1';
  respond([200, { answer: 'ok', sessionId: 'sid-1' }]);
  await callAI('ask', { question: 'why?' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].sessionId, 'sid-1');
  assert.deepEqual(sent[0].privateSourceIds, ['S2']);
  assert.equal(sent[0].sources, undefined);
});

test('an expired session is retried once, transparently, with the full sources', async () => {
  state.sessionId = 'sid-old';
  respond(expired, [200, { answer: 'ok', sessionId: 'sid-new' }]);
  const data = await callAI('plan');
  assert.equal(data.answer, 'ok');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].sources, state.sources);
  assert.equal(sent[1].sessionId, undefined);
  assert.equal(state.sessionId, 'sid-new');
});

test('the retry happens only once; a second failure surfaces as an error', async () => {
  state.sessionId = 'sid-old';
  respond(expired, expired);
  await assert.rejects(callAI('plan'), /expired/);
  assert.equal(sent.length, 2);
});
