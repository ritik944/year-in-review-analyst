import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { OUTPUT_SCHEMAS } from '../schemas.js';
import { systemPrompt, userPrompt, TOOL_DESCRIPTIONS } from '../prompts.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5';
let client;

/**
 * Generate validated structured output via forced tool use (one retry on invalid output).
 * @param {'analyze'|'ask'|'challenge'|'story'} task
 */
export async function generate(task, ctx) {
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || process.env.anthropic_api });
  const schema = OUTPUT_SCHEMAS[task];
  const tool = { name: `submit_${task}`, description: TOOL_DESCRIPTIONS[task], input_schema: z.toJSONSchema(schema) };
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: systemPrompt(ctx.reviewType),
      messages: [{ role: 'user', content: userPrompt(task, ctx) }],
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
    });
    const block = res.content.find((b) => b.type === 'tool_use');
    const parsed = schema.safeParse(block?.input);
    if (parsed.success) return parsed.data;
    lastError = parsed.error;
  }
  throw new Error(`Model output failed validation: ${lastError?.message ?? 'no tool output'}`);
}
