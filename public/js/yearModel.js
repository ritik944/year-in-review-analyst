// Pure: turns the analysis result into the 12 month rows every yearline view draws. No DOM.

const LEVELS = new Set(['drained', 'neutral', 'energized']);

/** The most frequent 4-digit year among the given strings. */
const commonYear = (dates) => {
  const count = new Map();
  for (const d of dates) count.set(d.slice(0, 4), (count.get(d.slice(0, 4)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

/**
 * @param {{month:string, level:string, reason:string, evidenceIds?:string[]}[]} energy only months with data
 * @param {{month:string, items:number, thin:boolean}[]} coverage 12 rows of the main year
 * @param {{id:string, date:string, title:string, kind:string, evidenceIds:string[]}[]} events
 * @returns {{year:string, months:Object[], events:Object[], outside:Object[], otherMonths:Object[]}}
 *   a month's `level` is null when there is no data for it; `outside`/`otherMonths` fall in other years
 */
export function buildYear(energy, coverage, events) {
  const year = coverage[0]?.month.slice(0, 4) ?? commonYear([...energy.map((m) => m.month), ...events.map((e) => e.date)]);
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const row = (month) => {
    const e = energy.find((m) => m.month === month);
    const c = coverage.find((m) => m.month === month);
    const level = String(e?.level).toLowerCase();
    return {
      month,
      level: LEVELS.has(level) ? level : null,
      reason: e?.reason ?? '',
      evidenceIds: e?.evidenceIds ?? [],
      items: c?.items ?? null,
      thin: Boolean(c?.thin && c.items), // an empty month says "No data" instead
      events: sorted.filter((ev) => ev.date.slice(0, 7) === month),
    };
  };
  const inYear = (s) => s.slice(0, 4) === year;
  return {
    year,
    months: Array.from({ length: 12 }, (_, i) => row(`${year}-${String(i + 1).padStart(2, '0')}`)),
    events: sorted,
    outside: sorted.filter((e) => !inYear(e.date)),
    otherMonths: energy.filter((m) => !inYear(m.month)).map((m) => row(m.month)),
  };
}
