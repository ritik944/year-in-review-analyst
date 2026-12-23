// The "Connect a source" panel on the first stage, and the return trip from Google.
import { $, h, say, showError } from '../dom.js';
import { state, save } from '../state.js';
import { takeOut } from '../undoSource.js';
import { addSource, renderSources, MAX_SOURCES } from '../sources.js';
import { supabase, arrivedAt } from '../supabaseClient.js';
import { takeProviderToken } from '../providerToken.js';
import { readReturn, messageFor, setPending, takePending, setNotice, takeNotice } from '../oauthReturn.js';
import { googleCalendar, defaultYear } from './googleCalendar.js';
import { whatsapp, calendarFile } from './fileExports.js';

const PLANNED = ['Notion', 'Slack'];
const googleOn = () => window.APP_CONFIG.googleEnabled === true;
const fileName = (year) => `google-calendar-${year}.ics`;

/** Clean the address bar and give the message key for a failed return, if there was one. */
function readArrival() {
  const { error, cleanPath } = readReturn(arrivedAt);
  if (cleanPath) window.history.replaceState(null, '', cleanPath);
  return error ?? takeNotice();
}

/** No session on the app page: take any reason along to the login page. */
export function leaveSignedOut() {
  takePending();
  const error = readArrival() ?? (new URL(arrivedAt).searchParams.has('code') ? 'no_session' : null);
  if (error) setNotice(error);
  window.location.replace('/');
}

/**
 * Run before the stored state is loaded, so another account can never receive or overwrite it.
 * @returns {Promise<{error:string|null, year:number|null, token:string|null}|null>} null when the page is leaving
 */
export async function checkReturn(session) {
  const token = takeProviderToken(); // always taken, so a token from plain sign-in is dropped here
  const pending = takePending();
  const error = readArrival();
  if (pending && pending.userId !== session.user.id) {
    setNotice('different_account');
    await supabase.auth.signOut({ scope: 'local' });
    window.location.replace('/');
    return null;
  }
  return { error, year: pending?.year ?? null, token: pending ? token : null };
}

const status = () => $('connect-status');

/** Show a result next to the connectors: focus moves to it, or it is announced when the user is busy elsewhere. */
function report(message, failed = false) {
  const el = status();
  el.textContent = message;
  el.classList.toggle('is-error', failed);
  const active = document.activeElement;
  const free = active === document.body || (active !== el && $('connectors').contains(active));
  if (free) el.focus();
  else say(message);
}

/** Whether a calendar import for `year` has somewhere to go. */
const hasRoom = (year) => state.sources.length < MAX_SOURCES || state.sources.some((s) => s.name === fileName(year));

async function importCalendar(year, token) {
  const analyze = $('analyze');
  analyze.disabled = true;
  report(`Reading your ${year} calendar from Google...`);
  try {
    const found = await googleCalendar.fetch({ year, token });
    if (!found.total) return report(`No events found in ${year} on your primary calendar. Nothing was added.`);
    const old = state.sources.find((s) => s.name === found.name);
    // Line marks point at the old file's lines, so a source that had any comes back wholly private.
    const marked = Boolean(old && !old.private && state.privateEvidenceIds.some((id) => id.startsWith(`${old.id}-`)));
    if (old) takeOut(state, old); // seals a private id, so its lines are never stored or shared later
    if (!addSource(found.name, found.text, Boolean(old?.private || marked))) return report('The calendar was not added.', true);
    if (marked) state.sources.at(-1).relocked = true;
    save();
    let message = `Added ${found.count} ${found.count === 1 ? 'event' : 'events'} from ${year} as ${found.name}${old ? ', replacing the earlier import' : ''}.`;
    if (found.count < found.total)
      message += ` ${found.total - found.count} events did not fit (a source holds 200,000 characters), so nothing after ${found.lastDate} is included.`;
    if (found.capped) message += ' Your calendar has more events than one import reads, so the latest ones are missing.';
    report(`${message} Event titles are sent for analysis like any other source.`);
  } catch (err) {
    report(err.message, true);
  } finally {
    renderSources();
  }
}

/** What would be lost by reloading the page: text that is only in memory. */
function unsavedText() {
  const names = state.sources.filter((s) => s.private && s.text).map((s) => s.name);
  if ($('paste-text').value.trim()) names.push('the text in the paste box');
  return names;
}

const LEAVE_MS = 10_000;
let leaving = false;

async function leaveForGoogle(session, year) {
  if (leaving) return; // a second start would replace the one-time secret that the first one needs on return
  leaving = true;
  report('Opening Google...');
  setPending(session.user.id, year);
  const redirectTo = `${window.location.origin}/app.html`;
  const { error } = await googleCalendar.connect({ supabase, user: session.user, redirectTo });
  setTimeout(() => (leaving = false), error ? 0 : LEAVE_MS); // in case the user stops the page from loading
  if (!error) return;
  takePending();
  report(
    error.code === 'manual_linking_disabled'
      ? 'Connecting a calendar is not set up for email accounts yet.'
      : 'Could not start the Google connection. Please try again.',
    true,
  );
}

const chosenYear = () => Number($('calendar-year').value);

function warnThenConnect(session, button) {
  const box = $('connect-warning');
  const year = chosenYear();
  if (!hasRoom(year)) return report(`You already have ${MAX_SOURCES} sources. Remove one first.`, true);
  const lost = unsavedText();
  if (!lost.length) return leaveForGoogle(session, year);
  const close = () => {
    box.hidden = true;
    box.replaceChildren();
  };
  const title = h('h4', { id: 'connect-warning-title', tabindex: '-1', text: 'Unsaved text will be lost' });
  box.replaceChildren(
    title,
    h('p', {
      text: `Connecting reloads this page. This is only kept in memory and you would have to add it again: ${lost.join(', ')}.`,
    }),
    h(
      'div',
      { class: 'row' },
      h('button', { type: 'button', text: 'Continue to Google', onclick: () => leaveForGoogle(session, chosenYear()) }),
      h('button', {
        type: 'button',
        class: 'secondary',
        text: 'Cancel',
        onclick: () => {
          close();
          button.focus();
        },
      }),
    ),
  );
  box.hidden = false;
  title.focus();
}

const row = (title, body, action) =>
  h('li', { class: 'conn' }, h('div', { class: 'conn-text' }, h('h4', { text: title }), ...body), action);

const note = (text) => h('p', { class: 'hint small', text });

const steps = (summary, items) =>
  h('details', { class: 'conn-steps small' }, h('summary', { text: summary }), h('ol', {}, ...items.map((text) => h('li', { text }))));

function calendarRow(session) {
  if (!googleOn()) {
    return row(
      calendarFile.label,
      [
        note('Import a calendar file (.ics).'),
        steps('How to export from Google Calendar', [
          'Open Google Calendar on a computer.',
          'Open Settings, then Import & export.',
          'Under Export, press Export. A .zip file downloads.',
          'Unzip it and choose the .ics file of the calendar you want.',
          'The export holds every year. Files can be up to 1 MB, and only the first 200,000 characters are read, so events may be missing from a busy calendar.',
        ]),
      ],
      h('button', { type: 'button', class: 'secondary', text: 'Choose .ics file', onclick: calendarFile.connect }),
    );
  }
  const current = new Date().getFullYear();
  const select = h(
    'select',
    { id: 'calendar-year' },
    ...Array.from({ length: 5 }, (_, i) => h('option', { value: current - i, text: String(current - i) })),
  );
  select.value = String(defaultYear());
  const button = h('button', { type: 'button', text: 'Connect Google Calendar' });
  button.addEventListener('click', () => warnThenConnect(session, button));
  return row(
    googleCalendar.label,
    [
      note("Read-only: Yearline can't change your calendar. Imports your primary calendar, up to today."),
      note('Event titles are sent for analysis like any other source. You go to Google and come back.'),
    ],
    h('div', { class: 'conn-action' }, h('label', { for: 'calendar-year', text: 'Year' }), select, button),
  );
}

/** Draw the panel, then finish whatever the return from Google started. */
export function initConnectors(session, back) {
  $('connectors').replaceChildren(
    h('h3', { id: 'connectors-title', text: 'Connect a source' }),
    h(
      'ul',
      { class: 'plain' },
      calendarRow(session),
      row(
        whatsapp.label,
        [
          note("Chats include other people's messages, so a chat is marked private when you add it."),
          steps('How to export a chat without media', [
            'Android: open the chat, tap the three dots, then More, Export chat, Without media.',
            'iPhone: open the chat, tap its name, then Export Chat, Without Media. Unzip the file it makes.',
            'Choose the .txt file here.',
          ]),
        ],
        h('button', { type: 'button', class: 'secondary', text: 'Choose chat .txt', onclick: whatsapp.connect }),
      ),
      ...PLANNED.map((name) => row(name, [note('Planned')])),
    ),
    h('div', { id: 'connect-warning', class: 'notice', role: 'group', 'aria-labelledby': 'connect-warning-title', hidden: true }),
    h('p', { id: 'connect-status', class: 'conn-status', tabindex: '-1' }),
  );

  // Back from Google without a reload: the page is as it was left.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    leaving = false;
    takePending();
    status().textContent = '';
  });

  const { error, year, token } = back;
  if (error) {
    const message = messageFor(error);
    if (year) report(`Calendar was not connected. ${message}`, true);
    showError(year ? `Calendar was not connected. ${message}` : message);
  } else if (year) {
    if (token) importCalendar(year, token);
    else report('Calendar was not connected. Click Connect to try again.', true);
  }
}
