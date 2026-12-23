// @ts-check
import { z } from 'zod';

const EnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  CLAUDE_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
});

/**
 * @typedef {{
 *   supabaseUrl: string, supabaseAnonKey: string, anthropicApiKey?: string,
 *   model: string, fakeLlm: boolean, port: number, production: boolean,
 *   googleEnabled?: boolean, vaultEnabled?: boolean
 * }} Config
 */

/**
 * Validate the environment once, at boot. Error messages name variables, never values.
 * @param {NodeJS.ProcessEnv} env
 * @returns {Config}
 */
export function loadConfig(env = process.env) {
  const fakeLlm = env.LLM_MODE === 'fake';
  const production = env.NODE_ENV === 'production';
  if (fakeLlm && production)
    throw new Error('LLM_MODE=fake is not allowed when NODE_ENV=production. Remove LLM_MODE or run outside production.');
  const parsed = EnvSchema.safeParse({ ...env, ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || env.anthropic_api || undefined });
  const invalid = parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
  if (parsed.success && !fakeLlm && !parsed.data.ANTHROPIC_API_KEY) invalid.push('ANTHROPIC_API_KEY (or set LLM_MODE=fake)');
  if (!parsed.success || invalid.length) {
    throw new Error(
      `Invalid environment configuration. Missing or invalid variables: ${[...new Set(invalid)].join(', ')}. See .env.example.`,
    );
  }
  const e = parsed.data;
  return {
    supabaseUrl: e.SUPABASE_URL,
    supabaseAnonKey: e.SUPABASE_ANON_KEY,
    anthropicApiKey: e.ANTHROPIC_API_KEY,
    model: e.CLAUDE_MODEL,
    fakeLlm,
    production,
    port: e.PORT,
    // Off unless set up: each shows interface that would otherwise lead to an error.
    googleEnabled: env.GOOGLE_ENABLED === 'true',
    vaultEnabled: env.VAULT_ENABLED === 'true',
  };
}
