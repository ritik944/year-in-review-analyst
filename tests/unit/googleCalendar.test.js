import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsToIcs } from '../../public/js/connectors/calendarIcs.js';
import { googleCalendar, defaultYear } from '../../public/js/connectors/googleCalendar.js';
import { ingestSource } from '../../src/ingest.js';

const timed = (summary, start, end, more = {}) => ({ summary, start: { dateTime: start }, end: { dateTime: end }, ...more });
const allDay = (summary, start, end) => ({ summary, start: { date: start }, end: { date: end } });
let n = 0;
const read = (text) => ingestSource({ id: `S${++n}`, name: 'google-calendar-2026.ics', text });
const convert = (events, opts) => eventsToIcs(events, { year: 2026, ...opts });

test('timed events keep their own local date and true length', () => {
  const { text, count } = convert([
    timed('Planning', '2026-03-05T09:00:00+05:30', '2026-03-05T10:30:00+05:30'),
    timed('Late release', '2026-03-31T23:00:00-07:00', '2026-04-01T01:00:00-07:00'),
    timed('Flight', '2026-05-02T10:00:00+05:30', '2026-05-02T12:00:00+01:00'),
  ]);
  assert.equal(count, 3);
  assert.deepEqual(
    read(text).map((i) => [i.date, i.hours, i.text]),
    [
      ['2026-03-05', 1.5, 'Planning (1.5h)'],
      ['2026-03-31', 2, 'Late release (2h)'],
      ['2026-05-02', 6.5, 'Flight (6.5h)'],
    ],
  );
});

test('all-day events have a date and no hours', () => {
  const [item] = read(convert([allDay('Offsite', '2026-06-10', '2026-06-13')]).text);
  assert.equal(item.date, '2026-06-10');
  assert.equal(item.hours, undefined);
  assert.equal(item.text, 'Offsite');
});

test('cancelled events and dates outside the year are left out', () => {
  const { count, total } = convert([
    timed('Cancelled', '2026-01-02T09:00:00Z', '2026-01-02T10:00:00Z', { status: 'cancelled' }),
    timed('Last year', '2025-12-31T23:00:00Z', '2026-01-01T01:00:00Z'),
    allDay('Next year', '2027-01-01', '2027-01-02'),
    { status: 'confirmed' },
  ]);
  assert.equal(count, 0);
  assert.equal(total, 0);
});

test('titles are escaped, folded at 75 bytes and cannot add calendar lines', () => {
  const title = `Sync; roadmap, Q3 \\ plan\nBEGIN:VEVENT ${'é😀 long words '.repeat(12)}end`;
  const { text } = convert([allDay(title, '2026-02-01', '2026-02-02'), allDay(undefined, '2026-02-03', '2026-02-04')]);
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(!text.includes('�'));
  const items = read(text);
  assert.equal(items.length, 2);
  assert.equal(items[0].text, title.replace(/\s+/g, ' ').slice(0, 300));
  assert.equal(items[1].text, 'Untitled event');
});

test('events that do not fit the limit are counted, earliest kept', () => {
  const events = Array.from({ length: 10 }, (_, i) => allDay(`Event ${i}`, `2026-01-${String(10 - i).padStart(2, '0')}`, '2026-01-11'));
  const out = convert(events, { limit: 400 });
  assert.ok(out.text.length <= 400);
  assert.ok(out.count > 0 && out.count < 10);
  assert.equal(out.total, 10);
  assert.equal(out.lastDate, `2026-01-${String(out.count).padStart(2, '0')}`);
  assert.equal(read(out.text).length, out.count);
});

test('the default year is the one just finished or nearly finished', () => {
  assert.equal(defaultYear(new Date(2026, 11, 23)), 2026);
  assert.equal(defaultYear(new Date(2027, 1, 1)), 2026);
  assert.equal(defaultYear(new Date(2027, 6, 1)), 2027);
});

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const fetchCalendar = (fetchImpl, now = new Date('2027-02-01T00:00:00Z')) =>
  googleCalendar.fetch({ year: 2026, token: 'tok', now, fetchImpl });

test('fetch pages through the primary calendar with only the fields needed', async () => {
  const calls = [];
  const out = await fetchCalendar(async (url, init) => {
    calls.push([new URL(url), init]);
    return calls.length === 1
      ? reply(200, { items: [allDay('One', '2026-01-05', '2026-01-06')], nextPageToken: 'p2' })
      : reply(200, { items: [allDay('Two', '2026-02-05', '2026-02-06')] });
  });
  assert.equal(out.count, 2);
  assert.equal(out.name, 'google-calendar-2026.ics');
  const [url, init] = calls[0];
  assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
  assert.equal(url.searchParams.get('fields'), 'items(summary,start,end,status,eventType),nextPageToken');
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  assert.equal(url.searchParams.get('timeMin'), '2025-12-31T00:00:00.000Z');
  assert.equal(url.searchParams.get('timeMax'), '2027-01-02T00:00:00.000Z');
  assert.equal(init.headers.Authorization, 'Bearer tok');
  assert.ok(!url.href.includes('tok&') && !url.searchParams.has('access_token'));
  assert.equal(calls[1][0].searchParams.get('pageToken'), 'p2');
});

test('working locations and birthdays are left out, and not counted', async () => {
  const typed = (eventType) => ({ ...allDay(eventType ?? 'plain', '2026-01-05', '2026-01-06'), eventType });
  const items = [undefined, 'default', 'workingLocation', 'birthday', 'outOfOffice', 'focusTime', 'fromGmail'].map(typed);
  const out = await fetchCalendar(async () => reply(200, { items }));
  assert.equal(out.total, 5);
  assert.doesNotMatch(out.text, /workingLocation|birthday/);
});

test('the current year stops at now', async () => {
  let url;
  await fetchCalendar(async (u) => ((url = new URL(u)), reply(200, { items: [] })), new Date('2026-07-04T12:00:00Z'));
  assert.equal(url.searchParams.get('timeMax'), '2026-07-04T12:00:00.000Z');
});

test('Google errors become clear messages', async () => {
  const fail = (status, reason) => fetchCalendar(async () => reply(status, { error: { errors: [{ reason }], message: 'raw text' } }));
  await assert.rejects(fail(401, 'authError'), /expired/);
  await assert.rejects(fail(403, 'insufficientPermissions'), /tick the calendar box/);
  await assert.rejects(fail(403, 'rateLimitExceeded'), /too many requests/);
  await assert.rejects(fail(429, 'rateLimitExceeded'), /too many requests/);
  await assert.rejects(fail(403, 'accessNotConfigured'), /not switched on/);
  await assert.rejects(fail(403, 'other'), /refused/);
  await assert.rejects(fail(500, 'backendError'), /error 500/);
  await assert.rejects(
    fetchCalendar(async () => Promise.reject(new TypeError('x'))),
    /Could not reach Google/,
  );
});

test('a reply that is cut off or never comes is an error, not a shorter calendar', async () => {
  let page = 0;
  const cutOff = async () => {
    page += 1;
    if (page === 1) return reply(200, { items: [allDay('One', '2026-01-05', '2026-01-06')], nextPageToken: 'p2' });
    return { ok: true, status: 200, json: async () => JSON.parse('{"items":[{"summ') };
  };
  await assert.rejects(fetchCalendar(cutOff), /Could not reach Google/);
  let signal;
  await fetchCalendar(async (_url, init) => ((signal = init.signal), reply(200, { items: [] })));
  assert.ok(signal instanceof AbortSignal);
});

test('connect links Google for an email user and reuses a linked Google identity', async () => {
  const calls = [];
  let current = null;
  const supabase = {
    auth: {
      getUser: async () => ({ data: { user: current }, error: null }),
      linkIdentity: async (a) => (calls.push(['link', a]), { error: null }),
      signInWithOAuth: async (a) => (calls.push(['oauth', a]), { error: null }),
    },
  };
  const redirectTo = 'https://app.test/app.html';
  await googleCalendar.connect({ supabase, user: { identities: [{ provider: 'email' }] }, redirectTo });
  await googleCalendar.connect({
    supabase,
    user: { identities: [{ provider: 'google', identity_data: { email: 'a@b.test' } }] },
    redirectTo,
  });
  // Linked since this session was stored: linking a second time would fail.
  current = { identities: [{ provider: 'google', identity_data: { email: 'a@b.test' } }] };
  await googleCalendar.connect({ supabase, user: { identities: [{ provider: 'email' }] }, redirectTo });
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['link', 'oauth', 'oauth'],
  );
  assert.equal(calls[0][1].options.scopes, 'https://www.googleapis.com/auth/calendar.events.readonly');
  assert.equal(calls[1][1].options.queryParams.login_hint, 'a@b.test');
});
