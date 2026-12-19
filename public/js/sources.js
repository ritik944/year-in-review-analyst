import { $, h, say, showError } from './dom.js';
import { state, save } from './state.js';
import { icon } from './icons.js';
import { countItems, iconForSource, detectKind } from './sourceMeta.js';

export const MAX_SOURCES = 5;
export const MAX_FILE_BYTES = 1_000_000;
const ALLOWED_EXT = ['.md', '.txt', '.csv', '.ics'];
const SAMPLES = [
  { name: 'journal-2026.md', url: '/sample/journal-2026.md', private: false },
  { name: 'expenses-2026.csv', url: '/sample/expenses-2026.csv', private: false },
  { name: 'calendar-2026.ics', url: '/sample/calendar-2026.ics', private: false },
  { name: 'private-notes-2026.md', url: '/sample/private-notes-2026.md', private: true },
];
const TEAM_SAMPLE = { name: 'team-retro-2026.md', url: '/sample/team-retro-2026.md', private: false };

/** @returns {string|null} A friendly error for an unacceptable file, else null. */
export function validateFile(file) {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) return `"${file.name}" is not supported. Use ${ALLOWED_EXT.join(', ')} files.`;
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" is larger than 1 MB. Please trim it and try again.`;
  return null;
}

/** Add a source; returns false (with an error shown) if the limit is reached. */
export function addSource(name, text, isPrivate = false) {
  if (state.sources.length >= MAX_SOURCES) {
    showError(`Maximum of ${MAX_SOURCES} sources. Remove one first.`);
    return false;
  }
  const used = new Set(state.sources.map((s) => s.id));
  const id = Array.from({ length: MAX_SOURCES }, (_, i) => `S${i + 1}`).find((x) => !used.has(x));
  state.sources.push({ id, name, text: text.slice(0, 200_000), private: isPrivate });
  state.sessionId = null; // the server session describes the previous set of sources
  renderSources();
  save();
  return true;
}

/** Add uploaded files, reporting problems per file. */
export async function addFiles(files) {
  for (const f of files) {
    const problem = validateFile(f);
    if (problem) {
      showError(problem);
      continue;
    }
    if (!addSource(f.name, await f.text())) break;
  }
}

/** Load the sample year (plus the team retro for Team reviews). */
export async function loadSample() {
  const list = state.reviewType === 'team' ? [...SAMPLES, TEAM_SAMPLE] : SAMPLES;
  // Keep Analyze disabled until every sample has arrived, so a fast click never analyzes a partial year.
  $('analyze').disabled = true;
  try {
    const texts = await Promise.all(
      list.map(async (s) => {
        const res = await fetch(s.url);
        if (!res.ok) throw new Error(`Could not load sample ${s.name}.`);
        return res.text();
      }),
    );
    state.sources = [];
    list.forEach((s, i) => addSource(s.name, texts[i], s.private));
    say(`Sample year loaded (${list.length} sources). The private notes are pre-marked Private.`);
  } finally {
    renderSources();
  }
}

/** Re-render the added sources as compact chips (name, item count, lock toggle, remove). */
export function renderSources() {
  const list = $('sources');
  $('analyze').disabled = !state.sources.length;
  $('source-count').textContent = `${state.sources.length} of ${MAX_SOURCES} sources`;
  if (!state.sources.length) {
    list.replaceChildren(h('li', { class: 'hint', text: 'Nothing added yet.' }));
    return;
  }
  list.replaceChildren(
    ...state.sources.map((s) => {
      const lock = h('button', {
        type: 'button',
        class: 'icon-btn',
        'aria-pressed': String(Boolean(s.private)),
        'aria-label': `Keep ${s.name} private`,
        title: 'Private sources never reach your shared story',
        onclick: () => {
          s.private = !s.private;
          lock.setAttribute('aria-pressed', String(s.private));
          lock.replaceChildren(icon(s.private ? 'lock' : 'unlock', { size: 16 }));
          chip.classList.toggle('is-private', s.private);
          save();
        },
      });
      lock.replaceChildren(icon(s.private ? 'lock' : 'unlock', { size: 16 }));
      const n = countItems(s.name, s.text);
      // Private text is never stored, so after a reload a private source has a name but no text.
      const count = s.private && !s.text ? 'Text not kept; add it again' : `${n} item${n === 1 ? '' : 's'}`;
      const chip = h(
        'li',
        { class: `source-chip${s.private ? ' is-private' : ''}` },
        icon(iconForSource(s.name), { size: 16 }),
        h('span', { class: 'source-name', text: s.name }),
        h('span', { class: 'type-chip', text: detectKind(s.name, s.text) }),
        h('span', { class: 'source-count', text: count }),
        lock,
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            'aria-label': `Remove ${s.name}`,
            onclick: () => {
              state.sources = state.sources.filter((x) => x !== s);
              state.sessionId = null;
              renderSources();
              save();
              $('load-sample').focus();
            },
          },
          icon('x', { size: 16 }),
        ),
      );
      return chip;
    }),
  );
}

/** Wire the single drop zone: drag-and-drop plus the Browse button. */
export function initDropzone() {
  const zone = $('dropzone');
  $('browse').addEventListener('click', () => $('file-input').click());
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('is-drop');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-drop'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    zone.classList.remove('is-drop');
    showError('');
    await addFiles([...(e.dataTransfer?.files ?? [])]);
  });
}
