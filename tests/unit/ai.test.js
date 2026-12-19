import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { generate as fake } from '../../src/llm/fake.js';
import { listen } from './http.js';

const TOKENS = { 'tok.user.a': 'user-a', 'tok.user.b': 'user-b' };
const sources = [
  { id: 'S1', name: 'journal.md', text: '## 2026-03-04\nShipped it, proud.\n\n## 2026-03-20\nLate night, exhausted.', private: false },
  { id: 'S2', name: 'private.md', text: '## 2026-05-02\nTherapy session about burnout symptoms.', private: true },
];
/** Every generate() call, so tests can see what reached the model. */
const calls = [];
let srv;

before(async () => {
  const config = loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', LLM_MODE: 'fake' });
  const generate = async (task, ctx) => {
    calls.push({ task, ctx });
    return fake(task, ctx);
  };
  srv = await listen(createApp(config, { generate, verify: async (t) => TOKENS[t] ?? null, buildId: 'test' }));
});
after(() => srv.close());

const ai = async (body, token = 'tok.user.a') => {
  const res = await fetch(`${srv.base}/api/ai`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
};
const insight = { id: 'I1', type: 'pattern', title: 'Late nights', explanation: 'e', confidence: 'low', evidenceIds: ['S1-L4'] };

test('analyze returns a sessionId; follow-ups can send it instead of the sources', async () => {
  const analyzed = await ai({ task: 'analyze', sources });
  assert.equal(analyzed.status, 200);
  assert.match(analyzed.data.sessionId, /^[a-f0-9]{64}$/);
  const asked = await ai({ task: 'ask', sessionId: analyzed.data.sessionId, question: 'How was March?' });
  assert.equal(asked.status, 200);
  assert.match(asked.data.answer, /March/);
  assert.equal(asked.data.sessionId, analyzed.data.sessionId);
});

test('another user, or an unknown session, gets 409 SESSION_EXPIRED', async () => {
  const { data } = await ai({ task: 'analyze', sources });
  const stolen = await ai({ task: 'plan', sessionId: data.sessionId }, 'tok.user.b');
  assert.equal(stolen.status, 409);
  assert.equal(stolen.data.error.code, 'SESSION_EXPIRED');
  assert.equal((await ai({ task: 'plan', sessionId: 'a'.repeat(64) })).status, 409);
});

test('the response cache keys on resolved content, so sources and sessionId requests share answers', async () => {
  const { data } = await ai({ task: 'analyze', sources });
  const n = calls.length;
  const viaSources = await ai({ task: 'ask', sources, question: 'Which month was best?' });
  const viaSession = await ai({ task: 'ask', sessionId: data.sessionId, question: 'Which month was best?' });
  assert.equal(calls.length, n + 1);
  assert.deepEqual(viaSession.data, viaSources.data);
});

test('story via session: stored private flags are enforced server-side, and request overrides apply', async () => {
  const { data } = await ai({ task: 'analyze', sources });
  const storyItems = () => calls.at(-1).ctx.items.map((i) => i.sourceId);

  const stored = await ai({ task: 'story', sessionId: data.sessionId, insights: [insight] });
  assert.equal(stored.status, 200);
  assert.equal(stored.data.excluded.sources, 1);
  assert.ok(!storyItems().includes('S2'), 'private source never reaches the model');
  assert.ok(!JSON.stringify(stored.data).includes('burnout'));

  const lineHidden = await ai({
    task: 'story',
    sessionId: data.sessionId,
    privateSourceIds: ['S2'],
    privateEvidenceIds: ['S1-L4'],
    insights: [insight],
  });
  assert.deepEqual(lineHidden.data.excluded, { sources: 1, insights: 1, evidence: 2 });

  const madePublic = await ai({ task: 'story', sessionId: data.sessionId, privateSourceIds: [], insights: [insight] });
  assert.equal(madePublic.data.excluded.sources, 0);
  assert.ok(storyItems().includes('S2'));
});
