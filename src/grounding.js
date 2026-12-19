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
      return {
        ...output,
        insights,
        monthlyEnergy: output.monthlyEnergy.map((m) => ({ ...m, evidenceIds: keepValid(m.evidenceIds, validIds) })),
        events: groundEvents(output.events, validIds),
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
