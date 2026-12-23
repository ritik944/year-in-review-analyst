// Ids of evidence lines, shared by the browser and the server. A long entry is several parts: the first is
// S1-L12 and part 2 is S1-L1000012, which keeps the S<n>-L<n> shape. A file never has a million lines.

const PART = 1_000_000;

/** @param {string} sourceId @param {number} line 1-based @param {number} part 0-based */
export const partId = (sourceId, line, part) => `${sourceId}-L${part * PART + line}`;

/** The id of the entry's first part. @param {string} id */
export const baseId = (id) => id.replace(/-L(\d+)$/, (_, n) => `-L${Number(n) % PART}`);

/** What to show the user for an id. @param {string} id */
export function evidenceLabel(id) {
  const part = Math.floor(Number(/-L(\d+)$/.exec(id)?.[1] ?? 0) / PART);
  return part ? `${baseId(id)}, part ${part + 1}` : id;
}
