import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toLines, chunkRanges, buildSegments, organize } from '../../src/organize.js';
import { createApp } from '../../src/app.js';
import { generate } from '../../src/llm/fake.js';
import { ingestSource } from '../../src/ingest.js';
import { organizedMarkdown } from '../../public/js/organizeText.js';
import { snapshot } from '../../public/js/persist.js';
import { listen, jwt } from './http.js';

const messy = readFileSync(new URL('../fixtures/messy-transcript.txt', import.meta.url), 'utf8');

/** Small seeded generator, so a failure can be repeated. */
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('property: whatever ranges come back, every line appears exactly once and in order', () => {
  const rnd = random(7);
  const int = (n) => Math.floor(rnd() * n);
  for (let run = 0; run < 500; run++) {
    const lines = Array.from({ length: 1 + int(30) }, (_, i) => (rnd() < 0.2 ? '' : `line ${i} of run ${run}`));
    const raw = Array.from({ length: int(8) }, () => {
      const startLine = int(lines.length + 6) - 3;
      return {
        startLine,
        endLine: startLine + int(10) - 2,
        title: 't',
        date: rnd() < 0.5 ? '2026-03-12' : 'x',
        basis: 'explicit',
        dateQuote: '',
      };
    });
    const segments = buildSegments(lines, raw);
    assert.deepEqual(
      segments.flatMap((s) => s.lines),
      lines,
    );
    for (const s of segments) assert.deepEqual(s.lines, lines.slice(s.startLine - 1, s.endLine));
  }
});

test('overlaps and bad ranges are rejected; uncovered lines are unplaced', () => {
  const lines = ['a', 'b', 'c', 'd'];
  const seg = (startLine, endLine) => ({ startLine, endLine, title: `t${startLine}`, month: '2026-01', basis: 'inferred' });
  const out = buildSegments(lines, [seg(2, 3), seg(3, 4), seg(0, 1), seg(4, 9)]);
  assert.deepEqual(
    out.map((s) => [s.startLine, s.endLine, s.unplaced]),
    [
      [1, 1, true],
      [2, 3, false],
      [4, 4, true],
    ],
  );
  assert.deepEqual([out[0].date, out[0].month, out[0].basis], [null, null, 'unknown']);
});

test('"explicit" needs the quote in those lines; impossible dates are dropped', () => {
  const lines = ['we met on 12 March', 'next Thursday we test', 'about 30 February 2026'];
  const seg = (n, extra) => ({ startLine: n, endLine: n, title: 't', basis: 'explicit', ...extra });
  const out = buildSegments(lines, [
    seg(1, { date: '2026-03-12', dateQuote: '12  march' }),
    seg(2, { date: '2026-03-19', dateQuote: '19 March' }),
    seg(3, { date: '2026-02-30', dateQuote: '30 February' }),
  ]);
  assert.deepEqual(
    out.map((s) => [s.date, s.month, s.basis, s.quote]),
    [
      ['2026-03-12', '2026-03', 'explicit', '12  march'],
      ['2026-03-19', '2026-03', 'inferred', ''],
      [null, null, 'unknown', ''],
    ],
  );
});

test('long lines are wrapped at sentence ends; very large text is split into two calls', async () => {
  const lines = toLines(`${'A sentence here. '.repeat(40)}\nshort`);
  assert.ok(lines.length > 2 && lines.every((l) => l.length <= 300));
  assert.equal(lines.join(' ').replace(/\s+/g, ' '), `${'A sentence here. '.repeat(40)}short`);
  const big = Array.from({ length: 1500 }, (_, i) => `${i} ${'x'.repeat(90)}`);
  const ranges = chunkRanges(big);
  assert.equal(ranges.length, 2);
  assert.deepEqual([ranges[0][0], ranges[1][0], ranges[1][1]], [1, ranges[0][1] + 1, 1500]);
  let calls = 0;
  await organize({ name: 'b.txt', text: big.join('\n'), reviewType: 'personal' }, async () => {
    calls += 1;
    return { segments: [] };
  });
  assert.equal(calls, 2);
});

test('the fixture organizes a messy transcript, and the result parses into the right months', async () => {
  const { segments } = await organize({ name: 'sync.txt', text: messy, reviewType: 'team' }, generate);
  assert.deepEqual(
    segments.flatMap((s) => s.lines),
    toLines(messy),
  );
  const rows = segments.map((s) => (s.month ? s : { ...s, month: '2026-05' }));
  const items = ingestSource({ id: 'S1', name: 'sync.txt', text: organizedMarkdown(rows) });
  const monthWith = (re) => items.find((i) => re.test(i.text))?.month;
  assert.equal(monthWith(/checkout rewrite kicks off/), '2026-03');
  assert.equal(monthWith(/vendor contract/), '2026-04');
  assert.equal(monthWith(/shipped the new checkout/), '2026-06');
  assert.equal(monthWith(/hire a second backend/), '2026-05');
  assert.equal(monthWith(/load test course/), '2026-09');
  assert.ok(items.every((i) => i.month));
});

test('left-out rows are not written; original headings cannot start a new entry', () => {
  const md = organizedMarkdown([
    { title: 'One', date: '2026-03-12', month: '2026-03', lines: ['## 2025-01-01 old heading'] },
    { title: 'Two', date: null, month: '2026-04', lines: ['gone'], out: true },
  ]);
  assert.doesNotMatch(md, /gone/);
  assert.deepEqual(
    ingestSource({ id: 'S1', name: 'x.md', text: md }).map((i) => i.date),
    ['2026-03-12'],
  );
});

test('an organized private source never reaches storage', () => {
  const stored = snapshot({
    sources: [{ id: 'S1', name: 'a.txt', text: organizedMarkdown([{ title: 'T', month: '2026-01', lines: ['secret'] }]), private: true }],
    evidence: {},
    privateEvidenceIds: [],
  });
  assert.doesNotMatch(JSON.stringify(stored), /secret/);
});

test('lines that open with another date or month leave a segment the model filed them under', () => {
  const lines = [
    'new job first day 1 july 2026',
    'aug - learning so much',
    'still learning',
    'Sep 3: first release',
    '2026-10-02 passed probation',
    'nice',
  ];
  const out = buildSegments(lines, [
    { startLine: 1, endLine: 6, title: 'Job', date: '2026-07-01', month: null, basis: 'explicit', dateQuote: '1 july 2026' },
  ]);
  assert.deepEqual(
    out.map((s) => [s.startLine, s.endLine, s.date ?? s.month, s.basis]),
    [
      [1, 1, '2026-07-01', 'explicit'],
      [2, 3, '2026-08', 'inferred'],
      [4, 4, '2026-09-03', 'inferred'],
      [5, 6, '2026-10-02', 'explicit'],
    ],
  );
  assert.deepEqual(
    out.flatMap((s) => s.lines),
    lines,
  );
});

test('a speaker called June, a month in passing and the same day again do not cut a segment', () => {
  const whole = (lines) =>
    buildSegments(lines, [
      { startLine: 1, endLine: lines.length, title: 'T', date: '2026-03-12', month: null, basis: 'explicit', dateQuote: '12 March 2026' },
    ]).length;
  assert.equal(whole(['12 March 2026', 'June: hello', 'Tom: hi', 'June: bye']), 1);
  assert.equal(
    whole([
      '12 March 2026',
      'may I ask about this',
      'due by March 3',
      'april trip was planned',
      '12/03/2026 more',
      '2026-03-12 again',
      'march: still',
    ]),
    1,
  );
});

let server;
before(async () => {
  const config = { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'k', model: 'fake', fakeLlm: true, production: false };
  const app = createApp(config, { generate, verify: async (t) => (t.startsWith('bad') ? null : 'user-1') });
  server = await listen(app);
});
after(() => server.close());

const post = (body, token = jwt({ sub: 'user-1' })) =>
  fetch(`${server.base}/api/organize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('POST /api/organize needs sign-in, validates the body and returns rebuilt segments', async () => {
  assert.equal((await post({ name: 'a', text: 'b' }, null)).status, 401);
  assert.equal((await post({ name: 'a', text: 'b' }, 'bad.token.here')).status, 401);
  assert.equal((await post({ name: 'a', text: '' })).status, 400);
  assert.equal((await post({ name: 'a', text: '   \n  ' })).status, 400);
  assert.equal((await post({ name: 'a', text: 'b', modified: 'yesterday' })).status, 400);
  const res = await post({ name: 'sync.txt', text: messy });
  assert.equal(res.status, 200);
  const { segments } = await res.json();
  assert.ok(segments.length > 3);
});
