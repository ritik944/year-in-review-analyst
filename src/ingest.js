/**
 * Pure, deterministic ingestion: raw source text -> evidence items + monthly stats.
 * @typedef {{id:string, sourceId:string, date:string|null, month:string|null, text:string, amount?:number, category?:string}} EvidenceItem
 */

const MAX_TEXT = 300;
const DATE_RE = /(\d{4})-(\d{2})-(\d{2})/;

/** @param {string|null} date */
const monthOf = (date) => (date ? date.slice(0, 7) : null);
const clip = (s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

/** Minimal CSV line splitter supporting quoted fields. */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** @returns {EvidenceItem[]} */
function ingestCsv(sourceId, lines) {
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = (re) => header.findIndex((h) => re.test(h));
  const [iDate, iAmt, iCat] = [col(/date|day|when/), col(/amount|cost|price|total|spend/), col(/categ|type|tag/)];
  const items = [];
  lines.slice(1).forEach((line, idx) => {
    if (!line.trim()) return;
    const cells = splitCsvLine(line);
    const date = (cells[iDate] ?? '').match(DATE_RE)?.[0] ?? null;
    const amount = Number.parseFloat(cells[iAmt]);
    const item = {
      id: `${sourceId}-L${idx + 2}`,
      sourceId,
      date,
      month: monthOf(date),
      text: clip(header.map((h, i) => `${h}: ${cells[i] ?? ''}`).join(', ')),
    };
    if (Number.isFinite(amount)) item.amount = amount;
    if (iCat >= 0 && cells[iCat]) item.category = cells[iCat];
    items.push(item);
  });
  return items;
}

/** Text/markdown: a dated heading or dated line starts an entry; following lines belong to it. */
function ingestText(sourceId, lines) {
  const items = [];
  let current = null;
  const flush = () => {
    if (current && current.text.trim()) items.push({ ...current, text: clip(current.text) });
    current = null;
  };
  lines.forEach((line, idx) => {
    const date = line.match(DATE_RE)?.[0];
    if (date) {
      flush();
      const rest = line.replace(/^#+\s*/, '').replace(DATE_RE, '').replace(/^[\s:\-–]+/, '');
      current = { id: `${sourceId}-L${idx + 1}`, sourceId, date, month: monthOf(date), text: rest };
    } else if (line.trim()) {
      if (!current) current = { id: `${sourceId}-L${idx + 1}`, sourceId, date: null, month: null, text: '' };
      current.text += ` ${line}`;
    }
  });
  flush();
  return items;
}

/**
 * @param {{id:string, name:string, text:string}} source
 * @returns {EvidenceItem[]}
 */
export function ingestSource(source) {
  const lines = source.text.split(/\r?\n/);
  const isCsv = /\.csv$/i.test(source.name) && lines.length > 1;
  return isCsv ? ingestCsv(source.id, lines) : ingestText(source.id, lines);
}

/** @param {EvidenceItem[]} items */
export function monthlyStats(items) {
  /** @type {Record<string,{entries:number, spend:number}>} */
  const stats = {};
  for (const it of items) {
    if (!it.month) continue;
    const m = (stats[it.month] ??= { entries: 0, spend: 0 });
    m.entries += 1;
    if (typeof it.amount === 'number') m.spend += it.amount;
  }
  for (const m of Object.values(stats)) m.spend = Math.round(m.spend * 100) / 100;
  return stats;
}
