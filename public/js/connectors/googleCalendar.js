// Google Calendar connector. The browser calls Google directly: the access token is used for this one
// import, is sent only to www.googleapis.com and is not stored.
import { eventsToIcs } from './calendarIcs.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const MAX_PAGES = 20;
const PAGE_MS = 30_000;
const DAY = 24 * 60 * 60_000;
/** Calendar entries that say nothing about what the year was like: one a day or one a contact. */
const NOT_EVENTS = new Set(['workingLocation', 'birthday']);

/** The year being reviewed: from July the current one, before that the one just finished. */
export const defaultYear = (now = new Date()) => (now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1);

const RATE = 'Google is getting too many requests. Wait a minute, then click Connect again.';

function failure(status, reason = '') {
  if (status === 401) return 'Google access expired. Click Connect again.';
  if (status === 429 || /rateLimit/i.test(reason)) return RATE;
  if (status !== 403) return `Google Calendar returned error ${status}. Please try again.`;
  if (reason === 'insufficientPermissions')
    return 'Yearline was not allowed to read your calendar. Click Connect again and tick the calendar box.';
  if (reason === 'accessNotConfigured') return 'The Google Calendar API is not switched on for this app yet.';
  return 'Google refused access to your calendar.';
}

async function readPage(url, token, fetchImpl) {
  let res;
  let data;
  try {
    res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(PAGE_MS),
    });
    // A page of events that is cut off must fail: read as empty, it would silently shorten the calendar.
    data = res.ok ? await res.json() : await res.json().catch(() => ({}));
  } catch {
    throw new Error('Could not reach Google. Check your connection and click Connect again.');
  }
  if (!res.ok) throw new Error(failure(res.status, data.error?.errors?.[0]?.reason));
  return data;
}

export const googleCalendar = {
  id: 'google-calendar',
  label: 'Google Calendar',

  /**
   * Leave for Google to grant read-only access. An account that already has a Google identity signs in again;
   * otherwise Google is linked to the signed-in account, which stays the same user.
   * @returns {Promise<{error:Object|null}>}
   */
  async connect({ supabase, user, redirectTo }) {
    // Asked for afresh: the stored session misses a link made in another tab, or one whose return trip failed.
    const { data } = await supabase.auth.getUser();
    const google = (data.user ?? user).identities?.find((i) => i.provider === 'google');
    const options = { redirectTo, scopes: SCOPE };
    if (!google) return supabase.auth.linkIdentity({ provider: 'google', options });
    const email = google.identity_data?.email;
    if (email) options.queryParams = { login_hint: email };
    return supabase.auth.signInWithOAuth({ provider: 'google', options });
  },

  /**
   * Events of one year from the primary calendar, as a source.
   * @param {{year:number, token:string, now?:Date, fetchImpl?:typeof fetch}} range
   * @returns {Promise<{name:string, text:string, count:number, total:number, lastDate:string|null, capped:boolean}>}
   */
  async fetch({ year, token, now = new Date(), fetchImpl = (...args) => window.fetch(...args) }) {
    // A day either side covers every time zone; eventsToIcs keeps only dates inside the year.
    const timeMin = Date.UTC(year, 0, 1) - DAY;
    const timeMax = Math.min(Date.UTC(year + 1, 0, 1) + DAY, now.getTime());
    const url = new URL(EVENTS_URL);
    url.search = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
      fields: 'items(summary,start,end,status,eventType),nextPageToken',
      timeMin: new Date(timeMin).toISOString(),
      timeMax: new Date(timeMax).toISOString(),
    });
    const events = [];
    let pageToken = '';
    for (let page = 0; page < MAX_PAGES && timeMax > timeMin; page++) {
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const data = await readPage(url.href, token, fetchImpl);
      events.push(...(data.items ?? []).filter((e) => !NOT_EVENTS.has(e.eventType)));
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return { name: `google-calendar-${year}.ics`, ...eventsToIcs(events, { year }), capped: Boolean(pageToken) };
  },
};
