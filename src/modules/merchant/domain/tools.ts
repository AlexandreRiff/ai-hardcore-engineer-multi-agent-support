import { z } from 'zod';
import { quoteInMessage } from '../../../shared/domain/quote.js';

export type ToolName = 'get_receivables' | 'get_terminal_status' | 'get_declined_transactions';
export type Day = 'today' | 'yesterday' | 'tomorrow';

const quote = z
  .string()
  .nullable()
  .describe('Exact words copied verbatim from the merchant message that justify calling this tool.');

export const receivablesArgs = z.object({
  day: z
    .enum(['today', 'yesterday', 'tomorrow'])
    .nullable()
    .describe('Day of the sales the merchant asks about, only if the message says it; otherwise null.'),
  quote,
});
export const terminalStatusArgs = z.object({ quote });
export const declinedTransactionsArgs = z.object({ quote });

/** Contrato de function calling das tools do Support (nome, descrição e parâmetros). */
export const SUPPORT_TOOLS: Record<ToolName, { description: string; schema: z.ZodObject }> = {
  get_receivables: {
    description:
      "Sales made by the merchant on a given day, with amount per payment method and the date each one is (or was) deposited in the merchant's account.",
    schema: receivablesArgs,
  },
  get_terminal_status: {
    description: "Status of the merchant's card machines: model, serial, connection type (Wi-Fi or 4G), online or offline and last contact.",
    schema: terminalStatusArgs,
  },
  get_declined_transactions: {
    description: 'Declined transactions of the merchant in the last 7 days, with the Getnet error code and reason.',
    schema: declinedTransactionsArgs,
  },
};

export interface ValidatedToolCall {
  name: ToolName;
  /** Só em `get_receivables`. */
  day?: Day;
  /** Verdadeiro quando o dia não veio da mensagem e o padrão ("ontem") foi usado. */
  dayDefaulted?: boolean;
}

export type ToolValidation = { ok: true; call: ValidatedToolCall } | { ok: false; name: string; reason: string };

const DAY_WORDS: Array<[Day, RegExp]> = [
  // "ontem" vence "hoje": quem pergunta do dinheiro de ontem quer saber se cai hoje.
  ['yesterday', /\b(ontem|onti|yesterday|yday)\b/],
  ['tomorrow', /\b(amanha|tomorrow|tmrw)\b/],
  ['today', /\b(hoje|hj|today)\b/],
];

/** O dia é decidido em código a partir da mensagem; o LLM não inventa data. */
export function dayFromMessage(message: string): Day | null {
  const text = message
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  for (const [day, pattern] of DAY_WORDS) if (pattern.test(text)) return day;
  return null;
}

/**
 * Valida uma chamada proposta pelo LLM: tool conhecida, argumentos pelo schema e citação
 * conferida na mensagem. O `user_id` nunca vem do LLM: é injetado por quem executa.
 */
export function validateToolCall(call: { name: string; args: Record<string, unknown> }, message: string): ToolValidation {
  const spec = SUPPORT_TOOLS[call.name as ToolName];
  if (!spec) return { ok: false, name: call.name, reason: 'unknown_tool' };
  const parsed = spec.schema.safeParse(call.args ?? {});
  if (!parsed.success) return { ok: false, name: call.name, reason: 'invalid_arguments' };
  const args = parsed.data as { quote?: string | null };
  if (!quoteInMessage(args.quote, message)) return { ok: false, name: call.name, reason: 'quote_not_in_message' };
  const name = call.name as ToolName;
  if (name !== 'get_receivables') return { ok: true, call: { name } };
  const day = dayFromMessage(message);
  return { ok: true, call: { name, day: day ?? 'yesterday', dayDefaulted: day === null } };
}
