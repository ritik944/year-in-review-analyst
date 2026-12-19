// @ts-check
/** Pure grounding: every cited id must exist; thin evidence is admitted, never hidden. */

const MIN_EVIDENCE = 2;

/**
 * @param {any} insight insight-shaped object (evidenceIds, confidence, evidenceNote)
 * @param {Set<string>} validIds
 */
export function groundInsight(insight, validIds) {
  const evidenceIds = (insight.evidenceIds ?? []).filter((id) => validIds.has(id));
  if (evidenceIds.length >= MIN_EVIDENCE) return { ...insight, evidenceIds };
  return {
    ...insight,
    evidenceIds,
    confidence: 'low',
    evidenceNote: `Thin evidence: based on ${evidenceIds.length} item(s)`,
  };
}

const keepValid = (ids, validIds) => (ids ?? []).filter((id) => validIds.has(id));

const MAX_EVENTS = 12;

/** Events must cite at least one real evidence id; the rest are dropped. Capped and sorted by date. */
export function groundEvents(events, validIds) {
  return (events ?? [])
    .map((e) => ({ ...e, title: String(e.title).slice(0, 60), evidenceIds: keepValid(e.evidenceIds, validIds) }))
    .filter((e) => e.evidenceIds.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_EVENTS);
}

const MAX_LINKS = 16;
const RELATIONS = new Set(['led_to', 'contributed_to', 'recovered_from', 'enabled']);

/**
 * Ground events and their links together. Events get stable ids E1..En in final (date) order;
 * links are remapped from the model's ids and kept only when both events exist, point forward,
 * and cite at least one real evidence id. Strength is decided here: thin = fewer than 2 valid ids.
 */
export function groundEventGraph(events, links, validIds) {
  const raw = (events ?? []).map((e, n) => ({ ...e, id: e.id || `E${n + 1}` }));
  const kept = groundEvents(raw, validIds);
  const byOldId = new Map();
  kept.forEach((e, n) => {
    if (!byOldId.has(e.id)) byOldId.set(e.id, n);
  });
  const grounded = kept.map((e, n) => ({ ...e, id: `E${n + 1}` }));
  const seen = new Set();
  const out = [];
  for (const l of links ?? []) {
    const from = byOldId.get(l.from);
    const to = byOldId.get(l.to);
    const evidenceIds = [...new Set(keepValid(l.evidenceIds, validIds))];
    const key = `${from}>${to}`;
    if (from == null || to == null || from >= to || !evidenceIds.length || !RELATIONS.has(l.relation) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      from: grounded[from].id,
      to: grounded[to].id,
      relation: l.relation,
      reason: String(l.reason ?? '').slice(0, 90),
      evidenceIds,
      strength: evidenceIds.length >= MIN_EVIDENCE ? 'strong' : 'thin',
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
 */
export function groundOutput(task, output, validIds, knownInsightIds = new Set()) {
  switch (task) {
    case 'analyze': {
      const insights = output.insights.map((i) => groundInsight(i, validIds));
      const graph = groundEventGraph(output.events, output.links, validIds);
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
      const thin = evidenceIds.length < MIN_EVIDENCE;
      return { ...output, evidenceIds, evidenceSufficiency: thin ? 'thin' : output.evidenceSufficiency };
    }
    case 'challenge':
      return { ...output, revisedInsight: groundInsight(output.revisedInsight, validIds) };
    default:
      return output;
  }
}
