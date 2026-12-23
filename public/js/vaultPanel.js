/**
 * "Saved year": the header button and dialog to save, unlock and delete the encrypted year.
 * Keys and the decrypted copy live in this module's memory only; leaving the page forgets them.
 */
import { $, h, uniqueId, say, showError } from './dom.js';
import { state, defaults, saveListeners } from './state.js';
import { clearUndo } from './undoSource.js';
import { yearPayload, yearPrint, restoreYear, missingPrivateText } from './persist.js';
import { supabase } from './supabaseClient.js';
import { vaultStore, StoreError } from './vaultStore.js';
import {
  MIN_PASSPHRASE,
  VaultError,
  unlockError,
  createVault,
  openWithPassphrase,
  openWithRecovery,
  sealYear,
  changePassphrase,
} from './vault.js';

let ctx; // { userId, email, store, onRestore }
let dialog, body, statusLine, opener, badge;
/** The stored row as last read (from refresh, only its date): undefined until read, null when there is none. */
let row;
/** While unlocked: { key, record, basedOn: updated_at of the copy we hold, print: what that copy contains }. */
let open = null;
/** A question or one-time code that replaces the cards until answered. */
let step = null;
let loadError = '';
let busy = false;
/** The dialog is open and not yet tidied up. */
let shown = false;
/** Lock was pressed while an action was running: it locks when that is done. */
let lockAfter = false;
/** Counts reads of the row, so an answer that arrives late never replaces a newer one. */
let reads = 0;
/** What the last action did, announced with the summary (inside the dialog, so screen readers hear it). */
let notice = '';

const date = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
const hasYear = () => Boolean(state.sources.length || state.insights.length || state.context.length || state.chat.length);
const unsaved = () => Boolean(open) && yearPrint(state) !== open.print;

/** Remember what the database holds. With no row there is nothing to be unlocked. */
function setRow(next) {
  row = next;
  if (!row) open = null;
}
const announce = () => (statusLine.textContent = `${notice} ${summary()}`.trim());

/** One line saying where things stand. */
function summary() {
  if (loadError) return loadError;
  if (row === undefined) return 'Checking for a saved year...';
  if (row === null) return 'Nothing is saved yet.';
  if (!open) return `Saved on ${date(row.updated_at)}. Locked.`;
  if (row.updated_at !== open.basedOn) return `Unlocked. A newer copy was saved elsewhere on ${date(row.updated_at)}.`;
  return `Unlocked. Saved on ${date(open.basedOn)}.${unsaved() ? ' You have unsaved changes.' : ''}`;
}

function showBadge() {
  let text = '';
  if (unsaved()) text = 'Unsaved changes';
  else if (open) text = 'Unlocked';
  else if (row) text = 'Locked';
  badge.textContent = text;
  badge.hidden = !text;
}

// ---- Building blocks ----
const button = (text, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick, text });

function field(label, props) {
  const id = uniqueId('vault');
  const input = h('input', { id, required: true, ...props });
  return [h('label', { for: id, text: label }), input];
}
const newSecret = (label) => field(label, { type: 'password', autocomplete: 'new-password' });
const oldSecret = (label) => field(label, { type: 'password', autocomplete: 'current-password' });

/** A form whose submit runs `job(values, submitButton)` and shows its error next to the fields. */
function form(fields, submitText, job, extra = []) {
  const error = h('p', { class: 'vault-error', role: 'alert' });
  const submit = h('button', { type: 'submit', text: submitText });
  const inputs = fields.map(([, input]) => input);
  // A username for password managers, so they file the passphrase apart from the sign-in password.
  const who = h('input', {
    class: 'sr-only',
    autocomplete: 'username',
    value: `${ctx.email} (saved year)`,
    readonly: true,
    tabindex: -1,
    'aria-hidden': 'true',
  });
  return h(
    'form',
    {
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        run(submit, error, () => job(inputs.map((i) => i.value)));
      },
    },
    who,
    ...fields.flat(),
    error,
    h('div', { class: 'row' }, submit, ...extra),
  );
}

/** Two new-passphrase fields must be long enough and agree. */
function chosen(passphrase, again) {
  if ([...passphrase].length < MIN_PASSPHRASE) throw new VaultError('PASSPHRASE', `Use at least ${MIN_PASSPHRASE} characters.`);
  if (passphrase !== again) throw new VaultError('PASSPHRASE', "The two passphrases don't match.");
  return passphrase;
}
const passphraseHint = () =>
  h('p', {
    class: 'hint small',
    text: `At least ${MIN_PASSPHRASE} characters. A few unrelated words work well. It is never sent anywhere.`,
  });

const WORKING = 'Working. This can take a few seconds.';

/** Run one action: one at a time, with a spinner while the browser derives keys. */
async function run(btn, errorEl, job) {
  if (busy) return;
  busy = true;
  reads++;
  notice = '';
  errorEl.textContent = '';
  btn.classList.add('loading');
  btn.setAttribute('aria-busy', 'true');
  statusLine.textContent = WORKING;
  try {
    if ($('main').getAttribute('aria-busy') === 'true') throw new StoreError('Wait for the current step to finish, then try again.');
    await job();
  } catch (err) {
    const known = err instanceof VaultError || err instanceof StoreError;
    errorEl.textContent = known ? err.message : 'Something went wrong. Nothing was changed.';
    if (!errorEl.isConnected) notice = errorEl.textContent; // the card it belongs to is gone
  } finally {
    busy = false;
    btn.classList.remove('loading');
    btn.removeAttribute('aria-busy');
    if (lockAfter) lock(errorEl.textContent);
    announce();
    showBadge();
    if (!dialog.open) report(errorEl.textContent);
  }
}

/** The dialog was closed before the action ended: say on the page how it went, so a failed save is not missed. */
function report(problem) {
  if (problem) showError(`Saved year: ${problem}`);
  else if (step) showError('"Saved year" needs your answer. Open it to go on.');
  else say(notice);
}

/** After every change in the tab. An analysis can end behind the open dialog, so "Save changes" follows it. */
function onSave() {
  showBadge();
  if (!dialog.open || !open || busy || step || loadError) return;
  statusLine.textContent = summary();
  body.firstElementChild.replaceWith(saveCard());
}

/** Show a question in place of the cards. The last choice is the safe one and gets the focus. */
function ask(title, message, choices) {
  step = { title, message, choices };
  render();
}

function card(title, ...kids) {
  // Focus returns to the "Saved year" card after actions: it is where the state shows.
  const heading = h('h3', { tabindex: -1, 'data-focus': title === 'Saved year' && Boolean(row), text: title });
  return h('section', { class: 'card' }, heading, ...kids);
}

/** Redraw, then move focus to the card that now matters. */
function render() {
  statusLine.textContent = busy ? WORKING : summary();
  showBadge();
  if (step) body.replaceChildren(stepCard());
  else if (loadError) body.replaceChildren(card('Saved year', h('div', { class: 'row' }, button('Try again', refresh))));
  else if (row === undefined) body.replaceChildren();
  else body.replaceChildren(saveCard(), savedCard());
  if (dialog.open) (body.querySelector('[data-focus]') ?? body.querySelector('h3') ?? dialog).focus();
}

function stepCard() {
  if (step.code) return codeCard();
  const error = h('p', { class: 'vault-error', role: 'alert' });
  const buttons = step.choices.map(([text, job, cls], i) => {
    const b = button(text, () => run(b, error, job), cls);
    if (i === step.choices.length - 1) b.dataset.focus = '';
    return b;
  });
  return card(step.title, h('p', { text: step.message }), error, h('div', { class: 'row' }, ...buttons));
}

const back = () => {
  step = null;
  render();
};

// ---- Saving ----
/** Ask before saving a year that lost its private text to a reload. */
function withPrivateCheck(job) {
  if (!missingPrivateText(state)) return job();
  ask(
    'Some private text is missing',
    'This tab was reloaded, and private text is never stored, so it is gone from this tab. If you save now, the saved year will not contain it. To keep it, add those sources and analyze again first.',
    [
      ['Save without it', job, 'secondary'],
      ['Cancel', back],
    ],
  );
}

/** Store a record; if another tab or device saved in between, ask before replacing that copy. */
async function store(record, key, basedOn, print, done) {
  const saved = await ctx.store.write(record, basedOn);
  if (saved) {
    setRow(saved);
    open = { key, record: saved, basedOn: saved.updated_at, print };
    notice = 'Your year is saved.';
    return done();
  }
  setRow(await ctx.store.load('updated_at'));
  ask(
    row ? 'A newer copy was saved' : 'The saved copy was deleted',
    row
      ? `Another tab or device saved a copy on ${date(row.updated_at)}. Replacing it discards that copy, including any passphrase change made there.`
      : 'It was deleted from another tab or device. Do you want to save this year again?',
    [
      [row ? 'Replace the newer copy' : 'Save again', () => store(record, key, undefined, print, done)],
      ['Cancel', back, 'secondary'],
    ],
  );
}

/** Show the new recovery code once; the vault is uploaded only after the user says they kept it. */
function showCode({ code, ...made }) {
  step = { code, ...made };
  render();
}

function codeCard() {
  const { code, record, key, basedOn, payload, print, then } = step;
  const note = h('span', { class: 'small', role: 'status' });
  const error = h('p', { class: 'vault-error', role: 'alert' });
  const id = uniqueId('vault');
  const kept = h('input', { id, type: 'checkbox' });
  const go = button('Save encrypted year', () =>
    run(go, error, () =>
      store(record, key, basedOn, print, () => {
        step = null;
        then(payload);
      }),
    ),
  );
  go.disabled = true;
  kept.addEventListener('change', () => (go.disabled = !kept.checked));
  const copy = button(
    'Copy code',
    async () => {
      try {
        await navigator.clipboard.writeText(code);
        note.textContent = 'Copied.';
      } catch {
        note.textContent = 'Copy was blocked. Select the code instead.';
      }
    },
    'secondary',
  );
  return card(
    'Your recovery code',
    h('p', {
      text: 'It is shown only once. Keep it somewhere safe, apart from your passphrase. If you lose both, your saved year cannot be recovered by anyone.',
    }),
    h('p', { class: 'vault-code', text: code }),
    h('div', { class: 'row' }, copy, note),
    h('div', { class: 'vault-check' }, kept, h('label', { for: id, text: 'I saved my recovery code' })),
    error,
    h('div', { class: 'row' }, go, button('Cancel', back, 'secondary')),
  );
}

/** Prepare a new vault (new data key and code) for `payload` and show the code. */
async function prepare(passphrase, payload, basedOn, then) {
  const made = await createVault(ctx.userId, passphrase, payload);
  const year = restoreYear(payload, ctx.userId, defaults());
  showCode({ ...made, basedOn, payload, print: yearPrint(year), then });
}

async function saveChanges() {
  const print = yearPrint(state);
  const record = await sealYear(ctx.userId, open.record, open.key, yearPayload(state));
  await store(record, open.key, open.basedOn, print, back);
}

function saveCard() {
  const title = 'Save this year';
  if (row && !open)
    return card(
      title,
      h('p', { class: 'hint', text: 'Unlock your saved year first. You can then choose to keep what is in this tab and save over it.' }),
    );
  if (!hasYear()) return card(title, h('p', { class: 'hint', text: 'Add something to your year first. Then you can save it here.' }));
  const note = h('p', {
    class: 'hint small',
    text: 'Saves the whole year, including the text of private sources, encrypted in your browser.',
  });
  if (open) {
    const error = h('p', { class: 'vault-error', role: 'alert' });
    const go = button('Save changes', () => run(go, error, () => withPrivateCheck(saveChanges)));
    go.disabled = !unsaved() && row.updated_at === open.basedOn;
    return card(title, h('p', { text: unsaved() ? 'You have unsaved changes.' : 'No changes since the last save.' }), note, error, go);
  }
  return card(
    title,
    note,
    form([newSecret('New passphrase'), newSecret('Repeat the passphrase')], 'Create recovery code', ([a, b]) => {
      const passphrase = chosen(a, b);
      return withPrivateCheck(() => prepare(passphrase, yearPayload(state), null, back));
    }),
    passphraseHint(),
  );
}

// ---- Opening ----
/** Put a year into the tab and draw it. Drawing also saves it; private text is left out of tab storage, as always. */
function swap(year) {
  clearUndo(); // a source removed before must not come back into the opened year
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, year);
  ctx.onRestore();
}

/** Open the year, or change nothing at all: a year saved by another version may have parts this one cannot draw. */
function apply(year, message) {
  if (state.owner !== ctx.userId) return; // signed out in the meantime
  const before = { ...state };
  step = null;
  notice = message;
  try {
    swap(year);
  } catch {
    swap(before);
    open = null; // so that "Save changes" cannot replace the year that could not be shown
    notice = 'This version of Yearline cannot show your saved year. It is still saved, and nothing in this tab was changed.';
  }
  render();
}

/** Put the decrypted year into the tab, asking first if that would replace something different. */
function restoreInto(payload) {
  const year = restoreYear(payload, ctx.userId, defaults());
  if (!year) throw unlockError();
  open.print = yearPrint(year);
  const opened = 'Your saved year is open.';
  if (!hasYear() || yearPrint(state) === open.print) return apply(year, opened);
  ask(
    'This tab already has a year',
    'Opening the saved year replaces what is in this tab. Keeping this tab lets you save it over the saved year.',
    [
      ['Open the saved year', () => apply(year, opened)],
      ['Keep what is in this tab', back, 'secondary'],
    ],
  );
}

/** Read the row again so we never work from an old copy. */
async function latest() {
  setRow(await ctx.store.load());
  if (row) return row;
  render();
  throw new StoreError('The saved year was deleted from another tab or device.');
}

async function unlock([passphrase]) {
  const found = await latest();
  const { text, key } = await openWithPassphrase(ctx.userId, found, passphrase);
  open = { key, record: found, basedOn: found.updated_at, print: '' };
  restoreInto(text);
}

async function recover([code, a, b]) {
  const passphrase = chosen(a, b);
  const found = await latest();
  const { text } = await openWithRecovery(ctx.userId, found, code);
  await prepare(passphrase, text, found.updated_at, restoreInto);
}

async function change([current, a, b]) {
  const next = chosen(a, b);
  const found = await latest();
  if (found.updated_at !== open.basedOn) throw new StoreError('A newer copy was saved elsewhere. Lock, then unlock it first.');
  const record = await changePassphrase(ctx.userId, found, current, next);
  const saved = await ctx.store.write(record, found.updated_at);
  if (!saved) throw new StoreError('A newer copy was just saved elsewhere. Nothing was changed.');
  setRow(saved);
  open = { ...open, record: saved, basedOn: saved.updated_at };
  render();
  notice = 'Passphrase changed. Your recovery code is the same.';
}

function askDelete() {
  ask('Delete the saved year?', 'The encrypted copy is removed from your account. This cannot be undone. What is in this tab stays.', [
    [
      'Delete for good',
      async () => {
        await ctx.store.remove();
        setRow(null);
        back();
        notice = 'Your saved year was deleted.';
      },
      'vault-danger',
    ],
    ['Keep it', back, 'secondary'],
  ]);
}

/** Forget the key. @param {string} [problem] what went wrong just before, so that it is still shown */
function lock(problem = '') {
  if (busy) {
    lockAfter = true;
    statusLine.textContent = 'Working. It locks when this is done.';
    return;
  }
  lockAfter = false;
  open = null;
  // A question about a newer copy holds the key as well, so it goes too.
  notice = step ? `${step.title}. Your changes were not saved.` : problem;
  step = null;
  render();
  announce();
}

function savedCard() {
  const title = 'Saved year';
  if (!row) return card(title, h('p', { class: 'hint', text: 'Nothing is saved yet.' }));
  const remove = h('div', { class: 'vault-delete' }, button('Delete saved year', askDelete, 'secondary'));
  if (open) {
    const changeForm = h(
      'details',
      {},
      h('summary', { text: 'Change passphrase' }),
      form(
        [oldSecret('Current passphrase'), newSecret('New passphrase'), newSecret('Repeat the new passphrase')],
        'Change passphrase',
        change,
      ),
      passphraseHint(),
    );
    return card(
      title,
      h('p', { class: 'hint small', text: 'Locking forgets the key. The year stays in this tab until you sign out.' }),
      h(
        'div',
        { class: 'row' },
        button('Lock', () => lock(), 'secondary'),
      ),
      changeForm,
      remove,
    );
  }
  const code = field('Recovery code', { type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters' });
  const recovery = h(
    'details',
    {},
    h('summary', { text: 'Forgot the passphrase? Use your recovery code' }),
    h('p', { class: 'hint small', text: 'You then choose a new passphrase and get a new recovery code. The old ones stop working.' }),
    form([code, newSecret('New passphrase'), newSecret('Repeat the new passphrase')], 'Recover', recover),
    passphraseHint(),
    h('p', { class: 'hint small', text: 'Lost both? The saved year cannot be recovered. You can delete it and save again.' }),
  );
  return card(title, form([oldSecret('Passphrase')], 'Unlock', unlock), recovery, remove);
}

// ---- Dialog ----
async function refresh() {
  // Redraw only when something changed, so a slow check never wipes what is being typed.
  const seen = () => JSON.stringify([loadError, row === undefined ? '' : (row?.updated_at ?? null)]);
  const before = seen();
  const mine = ++reads;
  try {
    const found = await ctx.store.load('updated_at');
    if (mine !== reads) return;
    loadError = '';
    setRow(found);
  } catch (err) {
    if (mine !== reads) return;
    loadError = err instanceof StoreError ? err.message : 'Could not reach your saved year. Check your connection and try again.';
  }
  showBadge();
  if (dialog.open && !busy && !step && seen() !== before) render();
}

function buildDialog() {
  statusLine = h('p', { class: 'vault-state', role: 'status' });
  body = h('div', { class: 'vault-cards' });
  const fact = (lead, text) => h('li', {}, h('strong', { text: `${lead}: ` }), text);
  dialog = h(
    'dialog',
    { class: 'vault', 'aria-labelledby': 'vault-title' },
    h('div', { class: 'row between' }, h('h2', { id: 'vault-title', text: 'Your encrypted year' }), button('Close', close, 'secondary')),
    statusLine,
    h(
      'div',
      { class: 'vault-facts' },
      h('h3', { text: "What is and isn't encrypted" }),
      h(
        'ul',
        {},
        fact('Encrypted', 'your saved year is encrypted in your browser before upload, including private text.'),
        fact('Not end-to-end encrypted', 'organizing and analysis. Our server and Claude read that text to do the work.'),
        fact('No recovery without a key', 'if you lose both your passphrase and your recovery code, nobody can recover the data.'),
      ),
      h('a', { href: '/privacy.html', target: '_blank', rel: 'noopener', text: 'Read the privacy page (new tab)' }),
    ),
    body,
  );
  dialog.addEventListener('cancel', tidy); // Escape
  dialog.addEventListener('close', tidy);
  document.body.append(dialog);
}

/**
 * Leave nothing behind when the dialog closes. Runs once per opening, as early as possible: the browser sends
 * "close" a frame late, when an action still running may already have a new question to ask.
 */
function tidy() {
  if (!shown) return;
  shown = false;
  step = null; // an unconfirmed recovery code is thrown away with its vault
  body.replaceChildren(); // and nothing typed stays in the page
  opener.focus();
}

function close() {
  dialog.close();
  tidy();
}

function show() {
  dialog.showModal();
  shown = true;
  showError('');
  notice = '';
  render();
  if (!busy) refresh();
}

/**
 * Add the "Saved year" button, if this server has saving switched on.
 * @param {{user: {id: string, email: string}, onRestore: () => void}} opts
 */
export function initVault({ user, onRestore }) {
  if (!window.APP_CONFIG.vaultEnabled) return;
  ctx = { userId: user.id, email: user.email, store: vaultStore(supabase, user.id), onRestore };
  badge = h('span', { class: 'vault-badge', hidden: true });
  opener = h('button', { type: 'button', class: 'secondary', onclick: show }, h('span', { text: 'Saved year' }), badge);
  $('signout').before(opener, ' ');
  buildDialog();
  saveListeners.add(onSave);
  refresh();
}
