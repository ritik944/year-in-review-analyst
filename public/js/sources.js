import { $, h, say, showError } from './dom.js';
import { state, save, MAX_SOURCES } from './state.js';
import { MAX_TEXT_CHARS, keepStart } from './textParts.js';
import { icon } from './icons.js';
import { countItems, iconForSource, detectKind } from './sourceMeta.js';
import { isChat, hasMessages, chatToMarkdown } from './connectors/whatsapp.js';
import { openPicker } from './connectors/fileExports.js';
import { removeSource, clearUndo, freeSourceId } from './undoSource.js';

export const MAX_FILE_BYTES = 1_000_000;
export { MAX_SOURCES, MAX_TEXT_CHARS };
export const NO_IDS = 'The sources changed too many times in this tab. Sign out to start a new year.';
let afterRender = (_list) => {};
/** @param {(list: HTMLElement) => void} fn called after the source chips are drawn, one chip per source in order */
export const onSourcesRendered = (fn) => {
  afterRender = fn;
};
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

/** How much of a source did not fit. */
const cutNote = (what, cut) => `${what} is longer than 200,000 characters, so its last ${cut.toLocaleString('en')} were left out.`;

/** Add a source; returns false (with an error shown) if the limit is reached. */
export function addSource(name, text, isPrivate = false) {
  if (state.sources.length >= MAX_SOURCES) {
    showError(`Maximum of ${MAX_SOURCES} sources. Remove one first.`);
    return false;
  }
  const id = freeSourceId(state);
  if (!id) {
    showError(NO_IDS);
    return false;
  }
  const kept = keepStart(text);
  const cut = text.length - kept.length; // characters left out: shown on the chip
  state.sources.push({ id, name, text: kept, private: isPrivate, ...(cut && { cut }) });
  if (cut) say(cutNote(name, cut));
  state.sessionId = null; // the server session describes the previous set of sources
  renderSources();
  save();
  return true;
}

/**
 * Add text the user brought. A chat starts private; a complete export also becomes one section per day.
 * @param {string} name
 * @param {string} text
 * @param {{modified?: string, chat?: boolean}} [about] the file's last change (YYYY-MM-DD); `chat` when the user said it is one
 */
export function addText(name, text, { modified, chat: saidChat = false } = {}) {
  const chat = saidChat || hasMessages(text);
  if (!addSource(name, isChat(text) ? (chatToMarkdown(text)?.text ?? text) : text, chat)) return false;
  Object.assign(state.sources[state.sources.length - 1], { modified, chat });
  renderSources();
  save();
  if (chat) say(`"${name}" is a chat with other people's messages, so it was marked private.`);
  return true;
}

/** Add uploaded files, reporting problems per file. `chat`: they were chosen as chats. */
export async function addFiles(files, chat = false) {
  for (const f of files) {
    const problem = validateFile(f);
    if (problem) {
      showError(problem);
      continue;
    }
    if (!addText(f.name, await f.text(), { modified: new Date(f.lastModified).toISOString().slice(0, 10), chat })) break;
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
    clearUndo();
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
    afterRender(list);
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
          save();
          renderSources(); // notes under the chip say whether it is private
          $('sources').children[state.sources.indexOf(s)].querySelector('[aria-pressed]').focus();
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
        h('span', { class: 'type-chip', text: s.chat ? 'Chat' : detectKind(s.name, s.text) }),
        h('span', { class: 'source-count', text: count }),
        lock,
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            'aria-label': `Remove ${s.name}`,
            onclick: () => removeSource(s, renderSources),
          },
          icon('x', { size: 16 }),
        ),
        s.cut ? h('p', { class: 'hint small source-note', text: cutNote('This source', s.cut) }) : '',
      );
      return chip;
    }),
  );
  afterRender(list);
}

/** Wire the single drop zone: drag-and-drop plus the Browse button. */
export function initDropzone() {
  const zone = $('dropzone');
  $('browse').addEventListener('click', () => openPicker());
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
