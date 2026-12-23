import { $, h, plural } from '../dom.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { privacySummary, privacyPrint } from '../privacy.js';
import { goneFrom } from '../results.js';
import { reviewedYear } from '../years.js';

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
  const a = h('a', { href: url, download: `my-${reviewedYear(state.coverage) ?? 'year'}-in-review.md` });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Live privacy checklist counts, computed from current state. */
export function privacyCounts() {
  const gone = goneFrom(state.sources);
  return {
    sources: state.sources.filter((x) => x.private).length,
    insights: state.insights.filter((x) => x.private).length,
    lines: state.privateEvidenceIds.filter((id) => !gone(id)).length,
  };
}

/** Render the privacy checklist, story preview and enable actions. */
export function renderStory() {
  const has = Boolean(state.story);
  const c = privacyCounts();
  // A story written before something was made private may still tell it, so it cannot be shared as it is.
  const outdated = has && Boolean(state.storyPrint) && state.storyPrint !== privacyPrint();
  $('copy-link').disabled = !has || outdated;
  $('download-md').disabled = !has || outdated;
  $('story-stale').hidden = !outdated;
  if (outdated) $('share-url').textContent = '';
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
