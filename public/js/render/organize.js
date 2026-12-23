// Organizing: the notes under each source chip, the review panel, undo, and the "entries were shortened" notice.
import { $, h, say, showError, focusHeading, plural } from '../dom.js';
import { startProgress } from '../progress.js';
import { state, save } from '../state.js';
import { organizeText } from '../api.js';
import { icon } from '../icons.js';
import { needsOrganizing, isTable } from '../sourceMeta.js';
import { orderQuestion, applyOrder } from '../dates.js';
import { isCsv, csvOrderQuestion, applyCsvOrder } from '../csv.js';
import { chatToMarkdown } from '../connectors/whatsapp.js';
import { organizedMarkdown } from '../organizeText.js';
import { retireId } from '../undoSource.js';
import { renderSources, onSourcesRendered, MAX_TEXT_CHARS, NO_IDS } from '../sources.js';
import { goStage } from '../stages.js';
import { MONTHS } from './timeline.js';
import { fullDate } from './yearParts.js';

/** What this tab changed, per source object. Kept in memory only, so original private text is never stored. */
const changes = new WeakMap();
/** @type {null|{source:any, andAnalyze:boolean, phase:'order'|'busy'|'review'|'error', rows?:any[], error?:string, abort?:AbortController, progress?:{end:()=>void}}} */
let review = null;
let analyze = () => {};

/** What to ask when a source's day and month could be either way round, or null. */
const question = (s) => (isCsv(s.name) ? csvOrderQuestion : orderQuestion)(s.text);
const pending = (s) => Boolean(s.text) && Boolean(question(s) || needsOrganizing(s.name, s.text));
const button = (text, onclick, props = {}) => h('button', { type: 'button', class: 'small', onclick, text, ...props });
const secondary = (text, onclick, props = {}) => button(text, onclick, { class: 'secondary small', ...props });
const chipOf = (source) => $('sources').children[state.sources.indexOf(source)];

/** @param {() => void} runAnalysis */
export function initOrganize(runAnalysis) {
  analyze = runAnalysis;
  onSourcesRendered(decorate);
}

/** "Analyze my year": organize each poorly dated source first, one at a time. */
export function analyzeWithOrganizing() {
  const next = state.sources.find(pending);
  if (!next) return skip();
  if (review?.source === next && review.phase !== 'error') {
    review.andAnalyze = true;
    return show();
  }
  start(next, true);
}

// ---- changing a source ----
/** @returns {boolean} false (with an error shown) when the text could not be changed */
function change(source, text, label) {
  const first = changes.get(source) ?? { original: source.text, originalId: source.id };
  if (!replaceText(source, text)) return false;
  changes.set(source, { ...first, text, label });
  renderSources();
  return true;
}

/** @param {string} [formerId] the id this text had before, when it is put back */
function replaceText(source, text, formerId) {
  // Private line marks point at line numbers, which are about to move: keep the whole source private instead.
  const marked = state.privateEvidenceIds.some((id) => id.startsWith(`${source.id}-`));
  if (!retireId(state, source, formerId)) {
    showError(NO_IDS);
    return false;
  }
  if (review?.source === source) close(); // its rows describe the old text
  source.text = text;
  if (!source.private && marked) source.private = source.relocked = true;
  renderSources();
  save();
  return true;
}

function undo(source) {
  const { original, originalId } = changes.get(source);
  changes.delete(source);
  source.relocked = false; // the marked lines are where they were
  replaceText(source, original, originalId);
  say(`${source.name} is back to the original text.`);
  chipOf(source)?.querySelector('.src-extra button')?.focus();
}

function answerOrder(source, order) {
  const chat = source.chat ? chatToMarkdown(source.text, order) : null;
  const waiting = review?.source === source && review.andAnalyze;
  if (!change(source, chat?.text ?? (isCsv(source.name) ? applyCsvOrder : applyOrder)(source.text, order), 'Dates set')) return;
  say(`Dates in ${source.name} read ${order === 'dmy' ? 'day first' : 'month first'}.`);
  if (waiting) analyzeWithOrganizing();
  else chipOf(source)?.querySelector('.src-extra button')?.focus();
}

// ---- chips ----
function orderButtons(source, { sample, dmy, mdy }) {
  const reading = (label, date) => (date ? `${label} (${fullDate(date)})` : label);
  return [
    h('p', { class: 'hint small', text: `Dates like ${sample} can be read two ways. Which comes first?` }),
    button(reading('Day first', dmy), () => answerOrder(source, 'dmy')),
    button(reading('Month first', mdy), () => answerOrder(source, 'mdy')),
  ];
}

function extras(source) {
  const out = [];
  if (source.chat) {
    const kept = source.private ? 'It is marked private, so it stays out of your shared story.' : 'It is not marked private.';
    out.push(h('p', { class: 'hint small', text: `A chat holds other people's messages. ${kept}` }));
  }
  if (source.relocked && source.private) {
    const text = 'Its lines moved, so lines you had marked private can no longer be told apart. The whole source is now private.';
    out.push(h('p', { class: 'hint small', text }));
  }
  if (!source.text) return out;
  const order = question(source);
  const done = changes.get(source);
  if (order) out.push(...orderButtons(source, order));
  else if (needsOrganizing(source.name, source.text)) {
    out.push(
      h('span', { class: 'pill pill-thin' }, icon('info', { size: 14 }), h('span', { text: 'Needs organizing' })),
      button('Organize', () => start(source, false), { 'aria-label': `Organize ${source.name}` }),
    );
  }
  if (done?.text === source.text) {
    out.push(
      h('span', { class: 'pill pill-ok' }, icon('check', { size: 14 }), h('span', { text: done.label })),
      secondary('Undo', () => undo(source), { 'aria-label': `Undo changes to ${source.name}` }),
      h('span', { class: 'hint small', text: 'Possible until you reload the page.' }),
    );
  }
  return out;
}

function decorate(list) {
  if (review && !state.sources.includes(review.source)) close();
  state.sources.forEach((s, i) => {
    const kids = extras(s);
    if (kids.length) list.children[i].append(h('div', { class: 'src-extra' }, ...kids));
  });
  renderShortened();
}

function renderShortened() {
  const items = state.shortened.flatMap((x) => {
    const source = state.sources.find((s) => s.id === x.sourceId); // not found once its text changed: that id is retired
    if (!source?.text) return [];
    const table = isTable(source.name, source.text);
    const what = `${plural(x.entries, 'long entry was', 'long entries were')} shortened in ${source.name}.`;
    const read = `Only ${table ? 'the first 300' : 'about the first 1,500'} characters of ${x.entries === 1 ? 'it' : 'each'} were read.`;
    if (table) return [h('p', { text: `${what} ${read}` })]; // one row or event is one entry: there is nothing to split
    return [
      h('p', { text: `${what} ${read}` }),
      secondary(`Organize ${source.name}`, () => {
        goStage('bring', { focus: false });
        start(source, false);
      }),
    ];
  });
  $('shortened-note').replaceChildren(...items);
  $('shortened-note').hidden = !items.length;
}

// ---- panel ----
function close() {
  review?.abort?.abort();
  review?.progress?.end();
  review = null;
  $('organize-panel').replaceChildren();
  $('organize-panel').hidden = true;
}

function cancel() {
  const { source } = review;
  close();
  (chipOf(source)?.querySelector('.src-extra button') ?? $('analyze')).focus();
}

/** Close the panel and analyze the sources as they are. */
function skip() {
  close();
  $('analyze').focus();
  analyze();
}

function start(source, andAnalyze) {
  close();
  showError('');
  review = { source, andAnalyze, phase: question(source) ? 'order' : 'busy' };
  if (review.phase === 'busy') run();
  else show();
}

async function run() {
  const mine = review;
  const { source } = mine;
  mine.phase = 'busy';
  mine.abort = new AbortController();
  show();
  try {
    const body = { name: source.name, text: source.text, modified: source.modified, reviewType: state.reviewType };
    const { segments } = await organizeText(body, mine.abort.signal);
    if (review !== mine) return;
    mine.rows = segments.filter((s) => s.lines.some((l) => l.trim())).map((s) => ({ ...s, out: false }));
    mine.phase = 'review';
    say(`${source.name} is ready to check.`);
  } catch (err) {
    if (review !== mine) return;
    mine.phase = 'error';
    mine.error = err.message;
    say('');
  }
  show();
}

/** Draw the panel for the current phase and move focus to its heading. */
function show() {
  const { phase, source } = review;
  review.progress?.end(); // a step list from an earlier draw keeps ticking otherwise
  const panel = $('organize-panel');
  const titles = { order: 'One question first', busy: 'Organizing', error: 'Organizing did not work', review: 'Check the dates' };
  const heading = h('h3', { id: 'organize-title', text: `${titles[phase]}: ${source.name}` });
  const escape = review.andAnalyze ? secondary('Analyze without organizing', skip) : '';
  const actions = (...kids) => h('div', { class: 'org-actions' }, ...kids, secondary('Cancel', cancel), escape);
  let body;
  if (phase === 'order') body = [h('div', { class: 'org-actions' }, ...orderButtons(source, question(source))), actions()];
  else if (phase === 'busy') {
    const steps = [`Claude is reading ${source.name}`, 'You check the dates', ...(review.andAnalyze ? ['Analyze your year'] : [])];
    const host = h('div', { class: 'progress' });
    review.progress = startProgress(steps, host);
    review.progress.next();
    body = [h('p', { class: 'hint small', text: 'Organizing sends the text of this source to Claude.' }), host, actions()];
  } else if (phase === 'error')
    body = [h('p', { class: 'org-error', role: 'alert', text: review.error }), actions(button('Try again', run))];
  else body = reviewBody(actions);
  panel.replaceChildren(heading, ...body);
  panel.hidden = false;
  focusHeading(heading);
}

/** "Mar 2026" options from the year before the earliest date found up to the latest. */
function monthOptions(rows, modified) {
  const found = rows.flatMap((r) => (r.month ? [Number(r.month.slice(0, 4))] : []));
  if (!found.length) found.push(Number(modified?.slice(0, 4)) || new Date().getFullYear());
  const options = [];
  for (let year = Math.min(...found) - 1; year <= Math.max(...found); year++) {
    MONTHS.forEach((name, i) => options.push({ value: `${year}-${String(i + 1).padStart(2, '0')}`, text: `${name} ${year}` }));
  }
  return options;
}

/** How sure we are about a row's date, in words. */
function certainty(row) {
  if (row.edited) return ['pill', 'Set by you', ''];
  if (row.basis === 'explicit') return ['pill pill-ok', row.date ? 'Date in text' : 'Month in text', `From "${row.quote}"`];
  if (row.basis === 'inferred') {
    return ['pill pill-thin', 'Guess', row.quote ? `A guess from "${row.quote}". Check it.` : 'A guess from the text around it. Check it.'];
  }
  return ['pill pill-thin', 'No date found', 'Pick a month, or leave it out.'];
}

function words(row) {
  const lines = row.lines.filter((l) => l.trim());
  const text = lines.join('\n');
  if (text.length <= 240 && lines.length <= 4) return h('p', { class: 'org-text', text });
  return h(
    'details',
    {},
    h('summary', { text: `${lines[0].slice(0, 100)}... (show all ${plural(lines.length, 'line', 'lines')})` }),
    h('p', { class: 'org-text', text }),
  );
}

function rowItem(row, i, options, update) {
  const id = `org-row-${i}`;
  const badge = h('p', { class: 'org-badge' });
  const paint = () => {
    const [cls, label, reason] = certainty(row);
    badge.replaceChildren(h('span', { class: cls, text: label }), reason ? h('span', { class: 'hint small', text: reason }) : '');
  };
  const set = (value) => {
    // A half-typed or six-digit year would not be read back as a date, so it counts as no month.
    const valid = /^(19|20)\d{2}-\d{2}(-\d{2})?$/.test(value);
    row.month = valid ? value.slice(0, 7) : null;
    row.date = valid && value.length === 10 ? value : null;
    row.edited = true;
    paint();
    update();
  };
  const onchange = (e) => set(e.target.value);
  const field = row.date
    ? h('input', { type: 'date', id, value: row.date, min: '1900-01-01', max: '2099-12-31', onchange })
    : h(
        'select',
        { id, onchange },
        h('option', { value: '', text: 'Pick a month' }),
        ...options.map((o) => h('option', { value: o.value, text: o.text, selected: o.value === row.month })),
      );
  const leave = h('input', {
    type: 'checkbox',
    id: `${id}-out`,
    onchange: (e) => {
      row.out = e.target.checked;
      update();
    },
  });
  paint();
  const group = h(
    'div',
    { class: 'org-row', role: 'group', 'aria-labelledby': `${id}-title` },
    h('div', {}, h('h4', { id: `${id}-title`, text: row.title || (row.unplaced ? 'Unplaced lines' : 'Untitled') }), words(row)),
    h(
      'div',
      { class: 'org-when' },
      badge,
      h('label', { for: id, text: row.date ? 'Date' : 'Month' }),
      field,
      h('span', { class: 'org-out' }, leave, h('label', { for: `${id}-out`, text: 'Leave out' })),
    ),
  );
  return h('li', {}, group);
}

function reviewBody(actions) {
  const { rows, source } = review;
  const reason = h('p', { class: 'hint small', id: 'org-reason', role: 'status' });
  const label = review.andAnalyze ? 'Use this and analyze' : 'Use this';
  const use = button(label, apply, { class: '', 'aria-describedby': 'org-reason' });
  const update = () => {
    const missing = rows.filter((r) => !r.out && !r.month).length;
    const none = rows.every((r) => r.out);
    const out = rows.filter((r) => r.out).length;
    use.disabled = none || missing > 0;
    if (none) reason.textContent = 'Everything is left out. Keep at least one section.';
    else if (missing)
      reason.textContent = `${plural(missing, 'section still needs', 'sections still need')} a month. Pick one or leave it out.`;
    else reason.textContent = out ? `${plural(out, 'section', 'sections')} will be left out.` : 'Every section has a place.';
  };
  const options = monthOptions(rows, source.modified);
  const list = h('ol', { class: 'org-rows plain' }, ...rows.map((r, i) => rowItem(r, i, options, update)));
  update();
  return [
    h('p', {
      class: 'hint small',
      text: 'Claude chose only the dates and headings. The words under each heading are yours, unchanged. You can undo this until you reload the page.',
    }),
    list,
    reason,
    actions(use),
  ];
}

function apply() {
  const { source, rows, andAnalyze } = review;
  const text = organizedMarkdown(rows);
  if (text.length > MAX_TEXT_CHARS) return showError('The organized text is too long for one source. Leave some sections out.');
  const out = rows.filter((r) => r.out).length;
  close();
  if (!change(source, text, 'Organized')) return;
  say(`Organized ${source.name}: ${plural(rows.length - out, 'section', 'sections')} placed, ${out} left out.`);
  if (andAnalyze) analyzeWithOrganizing();
  else chipOf(source)?.querySelector('.src-extra button')?.focus();
}
