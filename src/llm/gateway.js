// @ts-check
import { createClaudeGenerator } from './claude.js';
import { generate as fakeGenerate } from './fake.js';

/** Picks the real Claude client, or deterministic fixtures when LLM_MODE=fake (used by E2E). */
export const createGenerator = (config) => (config.fakeLlm ? fakeGenerate : createClaudeGenerator(config));
