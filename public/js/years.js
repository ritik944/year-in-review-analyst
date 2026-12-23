// The reviewed year comes from the data; the plan is for the year after it. No DOM.

/**
 * @param {{month:string, items:number}[]} [coverage] 12 rows from analyze
 * @returns {number|null} the reviewed year, or null before an analysis of dated entries
 */
export const reviewedYear = (coverage) => (coverage?.some((m) => m.items) ? Number(coverage[0].month.slice(0, 4)) : null);

/** @returns {string} Label of the plan stage. */
export function planLabel(coverage) {
  const year = reviewedYear(coverage);
  return year ? `Plan ${year + 1}` : 'Plan next year';
}
