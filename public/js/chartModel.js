// Pure geometry for the three charts (no DOM): calendar cells, axis ticks and stacked segments.

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Every day of a year placed in week columns that start on Monday.
 * @param {string} year 'YYYY'
 */
export function calendar(year) {
  const start = Date.UTC(Number(year), 0, 1);
  const lead = (new Date(start).getUTCDay() + 6) % 7;
  const count = (Date.UTC(Number(year) + 1, 0, 1) - start) / DAY_MS;
  const days = Array.from({ length: count }, (_, i) => ({
    date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
    week: Math.floor((i + lead) / 7),
    weekday: (i + lead) % 7,
  }));
  return {
    days,
    weeks: days.at(-1).week + 1,
    months: days.filter((d) => d.date.endsWith('-01')).map((d) => ({ month: d.date.slice(0, 7), week: d.week })),
  };
}

/** Heat step of a day: 0, 1, 2, 3, or 4 for four and more. */
export const heatLevel = (count) => Math.min(count, 4);

/**
 * Round axis values that cover `min`..`max`, always including zero.
 * @param {number} min zero or below
 * @param {number} max zero or above
 */
export function niceTicks(min, max) {
  const raw = (max - min || 1) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw);
  if (max === min) return [0, 1];
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/** Lowest and highest point any month's stack reaches. */
export function spendDomain(months) {
  const reach = (m, keep) => m.values.filter(keep).reduce((a, b) => a + b, 0);
  return [Math.min(0, ...months.map((m) => reach(m, (v) => v < 0))), Math.max(0, ...months.map((m) => reach(m, (v) => v > 0)))];
}

/**
 * One month's bar segments as percentages of the plot height, from its bottom edge. Spend stacks up from zero,
 * refunds (negative values) stack down.
 * @param {number[]} values one per series
 * @param {{min:number, max:number}} domain
 */
export function stackSegments(values, { min, max }) {
  const span = max - min || 1;
  let up = 0;
  let down = 0;
  return values.flatMap((value, series) => {
    if (!value) return [];
    const from = value > 0 ? up : (down += value);
    if (value > 0) up += value;
    return [{ series, value, bottom: ((from - min) / span) * 100, height: (Math.abs(value) / span) * 100 }];
  });
}
