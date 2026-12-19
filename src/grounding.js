/** Pure grounding: every cited id must exist; thin evidence is admitted, never hidden. */

const MIN_EVIDENCE = 2;

/**
 * @param {object} insight insight-shaped object (evidenceIds, confidence, evidenceNote)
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

/**
 * Apply grounding to any task output.
 * @param {'analyze'|'ask'|'challenge'|'story'} task
 * @param {any} output
 * @param {Set<string>} validIds
 */
export function groundOutput(task, output, validIds) {
  switch (task) {
    case 'analyze':
      return {
        ...output,
        insights: output.insights.map((i) => groundInsight(i, validIds)),
        monthlyEnergy: output.monthlyEnergy.map((m) => ({ ...m, evidenceIds: keepValid(m.evidenceIds, validIds) })),
      };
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
