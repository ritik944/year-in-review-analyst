// @ts-check
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { OUTPUT_SCHEMAS } from '../schemas.js';
import { systemBlocks, userBlocks, TOOL_DESCRIPTIONS } from '../prompts.js';
import { AppError } from '../errors.js';
import { ORGANIZE_TOOL, ORGANIZE_SYSTEM, OrganizeOutput, organizeBlocks } from '../organize.js';

const TIMEOUT_MS = 45_000;
const MAX_TOKENS = { analyze: 6000, ask: 1200, challenge: 1500, plan: 2000, story: 2000 };
/** Organizing reads up to 100K characters and lists every segment, so it gets more room and time. */
const ORGANIZE_MAX_TOKENS = 8000;
const ORGANIZE_TIMEOUT_MS = 90_000;

/**
 * All tools are sent on every call (forced via tool_choice) so the tools+system prefix is
 * identical across tasks and Anthropic's prompt cache can be reused.
 */
const TOOLS = Object.entries(OUTPUT_SCHEMAS).map(([task, schema]) => ({
  name: `submit_${task}`,
  description: TOOL_DESCRIPTIONS[task],
  input_schema: /** @type {any} */ (z.toJSONSchema(schema)),
}));

/**
 * Real Claude generator: validated structured output via forced tool use (one retry on invalid output).
 * Any upstream failure becomes a client-safe AI_UNAVAILABLE error.
 * @param {import('../config.js').Config} config
 * @returns {(task: import('../schemas.js').Task|'organize', ctx: any) => Promise<any>}
 */
export function createClaudeGenerator(config) {
  const client = new Anthropic({ apiKey: config.anthropicApiKey });
  return async (task, ctx) => {
    const organizing = task === 'organize';
    const schema = organizing ? OrganizeOutput : OUTPUT_SCHEMAS[task];
    const request = organizing
      ? {
          max_tokens: ORGANIZE_MAX_TOKENS,
          system: ORGANIZE_SYSTEM,
          messages: [{ role: 'user', content: organizeBlocks(ctx) }],
          tools: [ORGANIZE_TOOL],
        }
      : {
          max_tokens: MAX_TOKENS[task],
          system: systemBlocks(ctx.reviewType),
          messages: [{ role: 'user', content: userBlocks(task, ctx) }],
          tools: TOOLS,
        };
    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await client.messages.create(
          /** @type {any} */ ({ model: config.model, ...request, tool_choice: { type: 'tool', name: `submit_${task}` } }),
          { signal: AbortSignal.timeout(organizing ? ORGANIZE_TIMEOUT_MS : TIMEOUT_MS) },
        );
      } catch (err) {
        throw new AppError('AI_UNAVAILABLE', 'The AI service could not complete this request. Please try again.', err);
      }
      // A cut-off list would silently lose dates, and asking again would cut it off again.
      if (organizing && res.stop_reason === 'max_tokens')
        throw new AppError('AI_UNAVAILABLE', 'This text is too long to organize in one go. Try a smaller file.');
      const block = res.content.find((b) => b.type === 'tool_use');
      const parsed = schema.safeParse(block && 'input' in block ? block.input : undefined);
      if (parsed.success) return parsed.data;
    }
    throw new AppError('AI_UNAVAILABLE', 'The AI service returned an unusable answer. Please try again.');
  };
}
