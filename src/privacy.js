// @ts-check
import { baseId } from '../public/js/evidenceId.js';
import { basisOf } from '../public/js/results.js';
/** Pure, server-enforced privacy filtering for the shareable story. */

const MIN_SNIPPET = 20;

/**
 * Remove private sources' items, individually private items, and insights that are private or rest on anything private
 * or no longer present.
 * @param {import('./ingest.js').EvidenceItem[]} items
 * @param {{id:string, private:boolean}[]} sources
 * @param {any[]} insights
 * @param {string[]} [privateEvidenceIds]
 */
export function filterForStory(items, sources, insights, privateEvidenceIds = []) {
  const privateSources = new Set(sources.filter((s) => s.private).map((s) => s.id));
  // Marking one part of a long entry private covers the whole entry.
  const privateEntries = new Set(privateEvidenceIds.map(baseId));
  const privateItems = items.filter((i) => privateSources.has(i.sourceId) || privateEntries.has(baseId(i.id)));
  const privateIds = new Set(privateItems.map((i) => i.id));
  // What an insight may rest on: lines that are here and public, and whole sources without anything private. An id
  // that is no longer here (its source was removed or changed) is not on the list, so it counts as private.
  const mixed = new Set(privateItems.map((i) => i.sourceId));
  const publicSources = sources.map((s) => s.id).filter((id) => !privateSources.has(id) && !mixed.has(id));
  const open = new Set([...items.map((i) => i.id).filter((id) => !privateIds.has(id)), ...publicSources]);
  // An insight that names nothing may come from any of the sources.
  const restsOn = (i) => (basisOf(i).length ? basisOf(i) : sources.map((s) => s.id));
  const keptInsights = insights.filter((i) => !i.private && restsOn(i).every((id) => open.has(id)));
  return {
    items: items.filter((i) => !privateIds.has(i.id)),
    privateItems,
    insights: keptInsights,
    excluded: { sources: privateSources.size, insights: insights.length - keptInsights.length, evidence: privateItems.length },
  };
}

/** Candidate leak strings: private ids and private text snippets (>=20 chars). */
function leakTokens(privateItems) {
  return privateItems.flatMap((i) => [i.id, i.text.length >= MIN_SNIPPET ? i.text : null]).filter(Boolean);
}

/** @returns {string[]} ids of private items leaked into the story */
export function findLeaks(story, privateItems) {
  const haystack = JSON.stringify(story).toLowerCase();
  const found = [];
  for (const item of privateItems) {
    if (haystack.includes(item.id.toLowerCase())) found.push(item.id);
    // check any 20-char window of private text, so partial quotes are caught
    const t = item.text.toLowerCase();
    for (let i = 0; i + MIN_SNIPPET <= t.length; i += 10) {
      if (haystack.includes(t.slice(i, i + MIN_SNIPPET))) {
        found.push(item.id);
        break;
      }
    }
  }
  return found;
}

/** Last-resort redaction of leaked sections.
 * @param {{title:string, sections:{heading:string, body:string}[]}} story
 * @param {import('./ingest.js').EvidenceItem[]} privateItems */
export function redactLeaks(story, privateItems) {
  const tokens = leakTokens(privateItems);
  const clean = (s) => (findLeaks({ s }, privateItems).length || tokens.some((t) => s.includes(t)) ? '[redacted]' : s);
  return {
    title: clean(story.title),
    sections: story.sections.map((s) => ({ heading: clean(s.heading), body: clean(s.body) })),
  };
}
