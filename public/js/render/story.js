import { $, h } from '../dom.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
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

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Live privacy checklist counts, computed from current state. */
export function privacyCounts() {
  return {
    sources: state.sources.filter((x) => x.private).length,
    insights: state.insights.filter((x) => x.private).length,
    lines: state.privateEvidenceIds.length,
  };
}

/** Render the privacy checklist, story preview and enable actions. */
export function renderStory() {
  const has = Boolean(state.story);
  const c = privacyCounts();
  $('copy-link').disabled = !has;
  $('download-md').disabled = !has;
  $('privacy-checklist').replaceChildren(
    ...[
      ['Sources kept private', c.sources, `of ${plural(state.sources.length, 'source')}`],
      ['Insights kept private', c.insights, `of ${plural(state.insights.length, 'insight')}`],
      ['Evidence lines kept private', c.lines, 'chosen one by one'],
    ].map(([label, n, of]) =>
      h(
        'li',
        {},
        icon('shield', { size: 18 }),
        h('span', { class: 'check-label', text: label }),
        h('strong', { class: 'count', text: String(n) }),
        h('span', { class: 'hint small', text: of }),
      ),
    ),
  );
  $('privacy-preview').textContent = has ? privacySummary(state.excluded) : 'Generate your story to see what was left out.';
  $('privacy-preview').hidden = !has;
  if (!has) return $('story-out').replaceChildren(h('p', { class: 'hint', text: 'Your story will appear here.' }));
  $('story-out').replaceChildren(
    h('h3', { id: 'story-title', text: state.story.title }),
    ...state.story.sections.flatMap((s) => [h('h4', { text: s.heading }), h('p', { text: s.body })]),
  );
}
