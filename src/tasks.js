// @ts-check
import { ingestSource, monthlyStats, coverage } from './ingest.js';
import { groundOutput } from './grounding.js';
import { filterForStory, findLeaks, redactLeaks } from './privacy.js';
import { AppError } from './errors.js';

/** Map of cited evidence id -> {date, text}, so the UI can reveal the exact source line. */
function citedEvidence(output, items) {
  const cited = new Set(JSON.stringify(output).match(/S\d{1,2}-L\d+/g));
  return Object.fromEntries(items.filter((i) => cited.has(i.id)).map((i) => [i.id, { date: i.date, text: i.text }]));
}

/**
 * Per-month numbers for the sparkline cards: one row per month of the year, zeros where empty.
 * @param {{month:string}[]} cov coverage rows (12 months)
 * @param {Record<string,{entries:number, spend:number, meetingHours:number}>} stats
 * @returns {{month:string, journalEntries:number, meetingHours:number, spend:number}[]}
 */
export function monthlySeries(cov, stats) {
  return cov.map(({ month }) => ({
    month,
    journalEntries: stats[month]?.entries ?? 0,
    meetingHours: stats[month]?.meetingHours ?? 0,
    spend: stats[month]?.spend ?? 0,
  }));
}

/**
 * Story: private data never reaches the model, and the output is leak-checked.
 * @param {any} req
 * @param {any} ctx
 * @param {(task: import('./schemas.js').Task, ctx: any) => Promise<any>} generate
 */
async function runStory(req, ctx, generate) {
  const safe = filterForStory(ctx.items, req.sources, req.insights, req.privateEvidenceIds);
  const storyCtx = { ...ctx, items: safe.items, stats: monthlyStats(safe.items), insights: safe.insights };
  let story = await generate('story', storyCtx);
  if (findLeaks(story, safe.privateItems).length) story = await generate('story', storyCtx);
  if (findLeaks(story, safe.privateItems).length) story = redactLeaks(story, safe.privateItems);
  return { ...story, excluded: safe.excluded };
}

/**
 * Run one AI task end to end: ingest -> (privacy) -> LLM -> grounding.
 * @param {import('./schemas.js').AiRequest} req validated request
 * @param {(task: import('./schemas.js').Task, ctx: any) => Promise<any>} generate
 */
export async function runTask(req, generate) {
  const items = req.sources.flatMap(ingestSource);
  if (!items.length) throw new AppError('VALIDATION', 'No readable entries found in the sources.');
  const ctx = { ...req, items, stats: monthlyStats(items), coverage: coverage(items) };

  if (req.task === 'story') return runStory(req, ctx, generate);

  const insightIds = new Set('insights' in req ? req.insights.map((i) => i.id) : []);
  const output = groundOutput(req.task, await generate(req.task, ctx), new Set(items.map((i) => i.id)), insightIds);
  const withCoverage =
    req.task === 'analyze' ? { ...output, coverage: ctx.coverage, stats: monthlySeries(ctx.coverage, ctx.stats) } : output;
  return { ...withCoverage, evidence: citedEvidence(output, items) };
}
