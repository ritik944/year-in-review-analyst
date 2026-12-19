/** Pure, server-enforced privacy filtering for the shareable story. */

const MIN_SNIPPET = 20;

/**
 * Remove private sources' items and private/private-citing insights.
 * @param {import('./ingest.js').EvidenceItem[]} items
 * @param {{id:string, private:boolean}[]} sources
 * @param {any[]} insights
 */
export function filterForStory(items, sources, insights) {
  const privateSources = new Set(sources.filter((s) => s.private).map((s) => s.id));
  const privateItems = items.filter((i) => privateSources.has(i.sourceId));
  const privateIds = new Set(privateItems.map((i) => i.id));
  return {
    items: items.filter((i) => !privateIds.has(i.id)),
    privateItems,
    insights: insights.filter((i) => !i.private && !(i.evidenceIds ?? []).some((id) => privateIds.has(id))),
  };
}

/** Candidate leak strings: private ids and private text snippets (>=20 chars). */
function leakTokens(privateItems) {
  return privateItems.flatMap((i) => [i.id, i.text.length >= MIN_SNIPPET ? i.text : null]).filter(Boolean);
}

/** @returns {string[]} leaked tokens found in the story */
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

/** Last-resort redaction of leaked sections. */
export function redactLeaks(story, privateItems) {
  const tokens = leakTokens(privateItems);
  const clean = (s) => (findLeaks({ s }, privateItems).length || tokens.some((t) => s.includes(t)) ? '[redacted]' : s);
  return {
    title: clean(story.title),
    sections: story.sections.map((s) => ({ heading: clean(s.heading), body: clean(s.body) })),
  };
}
