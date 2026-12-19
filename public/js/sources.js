import { $, h, say, showError } from './dom.js';
import { state, save } from './state.js';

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
  state.sources = [];
  const list = state.reviewType === 'team' ? [...SAMPLES, TEAM_SAMPLE] : SAMPLES;
  for (const s of list) {
    const res = await fetch(s.url);
    if (!res.ok) throw new Error(`Could not load sample ${s.name}.`);
    addSource(s.name, await res.text(), s.private);
  }
  say(`Sample year loaded (${list.length} sources). The private notes are pre-marked Private.`);
}

/** Re-render the sources list. */
export function renderSources() {
  const list = $('sources');
  if (!state.sources.length) {
    list.replaceChildren(h('li', { class: 'hint', text: 'No sources yet.' }));
    return;
  }
  list.replaceChildren(
    ...state.sources.map((s) => {
      const cbId = `priv-${s.id}`;
      return h(
        'li',
        { class: 'source' },
        h('span', { text: `${s.id}: ${s.name} (${s.text.length} chars)` }),
        h(
          'span',
          { class: 'inline' },
          h('input', {
            type: 'checkbox',
            id: cbId,
            checked: s.private,
            onchange: (e) => {
              s.private = e.target.checked;
              save();
            },
          }),
          h('label', { for: cbId, text: 'Private' }),
        ),
        h('button', {
          type: 'button',
          class: 'secondary',
          'aria-label': `Remove ${s.name}`,
          onclick: () => {
            state.sources = state.sources.filter((x) => x !== s);
            renderSources();
            save();
            $('load-sample').focus();
          },
          text: 'Remove',
        }),
      );
    }),
  );
}
