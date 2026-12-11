import { z } from 'zod';

const bool = z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean());

export const envSchema = z.object({
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().default('postgres://getnet:getnet@postgres:5432/getnet'),
  LLM_BASE_URL: z.string().default('http://ollama:11434/v1'),
  LLM_API_KEY: z.string().default('ollama'),
  LLM_MODEL: z.string().default('getnet-chat'),
  LLM_TIMEOUT_MS: z.coerce.number().int().default(120000),
  EMBED_BASE_URL: z.string().default('http://ollama:11434/v1'),
  EMBED_MODEL: z.string().default('getnet-embed'),
  SEARXNG_URL: z.string().default('http://searxng:8080'),
  DEBUG_RESPONSE: bool.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Invalid configuration: ${parsed.error.message}`);
  return parsed.data;
}
