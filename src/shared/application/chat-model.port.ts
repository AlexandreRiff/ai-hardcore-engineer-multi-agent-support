import type { z } from 'zod';
import type { LlmUsage } from '../domain/agent-result.js';

export const CHAT_MODEL = Symbol('ChatModelPort');

export interface StructuredRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName: string;
  /** `short` para decisões (rota, argumentos); `long` para respostas. */
  size?: 'short' | 'long';
}

export interface StructuredResult<T> {
  value: T | null;
  usage: LlmUsage;
  /** Motivo da falha de validação na última tentativa, quando `value` é null. */
  error?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  schema: z.ZodObject;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

/** Porta do modelo de linguagem. Provedor fora lança `ProviderUnavailableError`. */
export interface ChatModelPort {
  /** Saída estruturada validada pelo schema; refaz uma vez com o motivo antes de devolver null. */
  structured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
  /** Function calling: devolve as chamadas propostas (o chamador valida). */
  toolCalls(req: { system: string; user: string; tools: ToolSpec[] }): Promise<{ calls: ToolCall[]; usage: LlmUsage }>;
}
