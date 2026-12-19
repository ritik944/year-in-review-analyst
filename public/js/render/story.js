import { $, h } from '../dom.js';
import { state } from '../state.js';
import { privacySummary } from '../privacy.js';

/** @returns {string} Base64url of the story JSON (UTF-8 safe). */
export function encodeStory(story) {
  const bytes = new TextEncoder().encode(JSON.stringify(story));
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @returns {string} Absolute share URL. */
export const shareUrl = (story = state.story) => `${window.location.origin}/share.html#${encodeStory(story)}`;

/** @returns {string} Story as Markdown. */
export function storyMarkdown(story) {
  return [`# ${story.title}`, ...story.sections.map((s) => `\n## ${s.heading}\n\n${s.body}`)].join('\n') + '\n';
}

/** Trigger a client-side Markdown download. */
export function downloadMarkdown(story) {
  const url = URL.createObjectURL(new Blob([storyMarkdown(story)], { type: 'text/markdown' }));
  const a = h('a', { href: url, download: 'my-2026-in-review.md' });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Render the story, privacy preview and enable actions. */
export function renderStory() {
  const has = Boolean(state.story);
  $('copy-link').disabled = !has;
  $('download-md').disabled = !has;
  $('privacy-preview').textContent = has ? privacySummary(state.excluded) : 'Generate a story to preview what is left out.';
  if (!has) return $('story-out').replaceChildren();
  $('story-out').replaceChildren(
    h('h3', { id: 'story-title', text: state.story.title }),
    ...state.story.sections.flatMap((s) => [h('h4', { text: s.heading }), h('p', { text: s.body })]),
  );
}
