// @ts-check
import { baseId } from '../public/js/evidenceId.js';
/** Pure grounding: every cited id must exist; thin evidence is admitted, never hidden. */

const MIN_EVIDENCE = 2;

/** How many entries the ids come from: parts of one long entry are one piece of evidence. */
const entryCount = (ids) => new Set(ids.map(baseId)).size;

/**
 * @param {any} insight insight-shaped object (evidenceIds, confidence, evidenceNote)
 * @param {Set<string>} validIds
 */
export function groundInsight(insight, validIds) {
  const evidenceIds = (insight.evidenceIds ?? []).filter((id) => validIds.has(id));
  if (entryCount(evidenceIds) >= MIN_EVIDENCE) return { ...insight, evidenceIds };
  return {
    ...insight,
    evidenceIds,
    confidence: 'low',
    evidenceNote: `Thin evidence: based on ${entryCount(evidenceIds)} item(s)`,
  };
}

const keepValid = (ids, validIds) => (ids ?? []).filter((id) => validIds.has(id));

const MAX_EVENTS = 12;

/**
 * An event resting only on month-only evidence gets that month as its date, never an invented day. One resting only on
 * undated evidence keeps the model's date, marked `guessed` so that the page says so.
 */
function honestDate(event, byId) {
  const cited = event.evidenceIds.map((id) => byId.get(id)).filter(Boolean);
  const months = cited.map((c) => c.month).filter(Boolean);
  if (cited.some((c) => c.date)) return event;
  if (!months.length) return cited.length ? { ...event, guessed: true } : event;
  const month = event.date.slice(0, 7);
  return { ...event, date: months.includes(month) ? month : months[0] };
}

/** Events must cite at least one real evidence id; the rest are dropped. Capped and sorted by date. */
export function groundEvents(events, validIds, items = []) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return (events ?? [])
    .map((e) => ({ ...e, title: String(e.title).slice(0, 60), evidenceIds: keepValid(e.evidenceIds, validIds) }))
    .filter((e) => e.evidenceIds.length > 0)
    .map((e) => honestDate(e, byId))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_EVENTS);
}

const MAX_LINKS = 16;
const RELATIONS = new Set(['led_to', 'contributed_to', 'recovered_from', 'enabled']);

/**
 * The model sometimes numbers a link's events wrongly while its evidence is right. Where the cited entries belong to
 * another event than the one named, that event is used; when it is unclear which one is meant, the link is dropped.
 * @param {number} from @param {number} to positions in `events`
 * @param {string[]} cited the link's evidence ids
 * @param {{evidenceIds:string[]}[]} events
 * @returns {number[]|null} the two positions
 */
function linkEnds(from, to, cited, events) {
  const entries = events.map((e) => new Set(e.evidenceIds.map(baseId)));
  const ids = cited.map(baseId);
  const hasFrom = ids.some((id) => entries[from].has(id));
  const hasTo = ids.some((id) => entries[to].has(id));
  if (hasFrom && hasTo) return [from, to];
  const left = ids.filter((id) => !entries[from].has(id) && !entries[to].has(id));
  const others = events.map((_, n) => n).filter((n) => left.some((id) => entries[n].has(id)));
  if (!others.length) return [from, to]; // it cites less than it could, but nothing that contradicts it
  if (others.length > 1 || hasFrom === hasTo) return null;
  return hasFrom ? [from, others[0]] : [others[0], to];
}

/**
 * Ground events and their links together. Events get stable ids E1..En in final (date) order;
 * links are remapped from the model's ids and kept only when both events exist, point forward,
 * and cite at least one real evidence id that does not belong to other events (see linkEnds). Strength is decided here: thin = fewer than 2 valid ids.
 */
export function groundEventGraph(events, links, validIds, items = []) {
  const raw = (events ?? []).map((e, n) => ({ ...e, id: e.id || `E${n + 1}` }));
  const kept = groundEvents(raw, validIds, items);
  const byOldId = new Map();
  kept.forEach((e, n) => {
    if (!byOldId.has(e.id)) byOldId.set(e.id, n);
  });
  const grounded = kept.map((e, n) => ({ ...e, id: `E${n + 1}` }));
  const seen = new Set();
  const out = [];
  for (const l of links ?? []) {
    const evidenceIds = [...new Set(keepValid(l.evidenceIds, validIds))];
    const named = [byOldId.get(l.from), byOldId.get(l.to)];
    if (named.includes(undefined)) continue;
    const ends = linkEnds(named[0], named[1], evidenceIds, kept);
    if (!ends) continue;
    const [from, to] = ends;
    const key = `${from}>${to}`;
    if (from >= to || !evidenceIds.length || !RELATIONS.has(l.relation) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      from: grounded[from].id,
      to: grounded[to].id,
      relation: l.relation,
      reason: String(l.reason ?? '').slice(0, 90),
      evidenceIds,
      strength: entryCount(evidenceIds) >= MIN_EVIDENCE ? 'strong' : 'thin',
    });
  }
  return { events: grounded, links: out.slice(0, MAX_LINKS) };
}

/** Plans may only link to insights that exist. */
const groundPlan = (plan, insightIds) => ({
  ...plan,
  goals: plan.goals.map((g) => ({ ...g, linkedInsightIds: g.linkedInsightIds.filter((id) => insightIds.has(id)) })),
});

/**
 * Apply grounding to any task output.
 * @param {import('./schemas.js').Task} task
 * @param {any} output
 * @param {Set<string>} validIds evidence ids present in the sources
 * @param {Set<string>} [knownInsightIds] insight ids a plan may link to (analyze uses its own output)
 * @param {import('./ingest.js').EvidenceItem[]} [items] the parsed evidence, for month-only dates
 */
export function groundOutput(task, output, validIds, knownInsightIds = new Set(), items = []) {
  switch (task) {
    case 'analyze': {
      const insights = output.insights.map((i) => groundInsight(i, validIds));
      const graph = groundEventGraph(output.events, output.links, validIds, items);
      return {
        ...output,
        insights,
        monthlyEnergy: output.monthlyEnergy.map((m) => ({ ...m, evidenceIds: keepValid(m.evidenceIds, validIds) })),
        ...graph,
        plan: groundPlan(output.plan, new Set(insights.map((i) => i.id))),
      };
    }
    case 'plan':
      return { ...output, plan: groundPlan(output.plan, knownInsightIds) };
    case 'ask': {
      const evidenceIds = keepValid(output.evidenceIds, validIds);
      const thin = entryCount(evidenceIds) < MIN_EVIDENCE;
      return { ...output, evidenceIds, evidenceSufficiency: thin ? 'thin' : output.evidenceSufficiency };
    }
    case 'challenge':
      return { ...output, revisedInsight: groundInsight(output.revisedInsight, validIds) };
    default:
      return output;
  }
}
