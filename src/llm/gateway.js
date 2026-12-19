import * as claude from './claude.js';
import * as fake from './fake.js';

/** Picks the real Claude client, or deterministic fixtures when LLM_MODE=fake (used by E2E). */
export const generate = (task, ctx) => (process.env.LLM_MODE === 'fake' ? fake : claude).generate(task, ctx);
