// Shared labels for months, energy levels and event kinds.

/** Energy levels: value drives the chart's y position; the label is always shown as text too. */
export const LEVEL = {
  drained: { label: 'Drained', value: -1 },
  neutral: { label: 'Steady', value: 0 },
  energized: { label: 'Energized', value: 1 },
};
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const KIND_LABEL = { turning_point: 'Turning point', high: 'High', low: 'Low', milestone: 'Milestone' };

/** @returns {string} Short month name for 'YYYY-MM' (or the input if unparsable). */
export const monthName = (m) => MONTHS[Number(String(m).slice(5, 7)) - 1] ?? m;
