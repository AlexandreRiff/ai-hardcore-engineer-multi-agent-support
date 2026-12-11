import type { AgentResult, DebugStep, Handoff, Language } from '../../../shared/domain/agent-result.js';
import type { Decline, Merchant, Sale, Terminal } from '../domain/types.js';

export const MERCHANT_REPOSITORY = Symbol('MerchantRepository');
export const SUPPORT_AGENT = Symbol('SupportAgent');

export interface MerchantRepository {
  findById(id: string): Promise<Merchant | null>;
  salesOn(merchantId: string, day: string): Promise<Sale[]>;
  terminals(merchantId: string): Promise<Terminal[]>;
  declines(merchantId: string, sinceDays: number): Promise<Decline[]>;
}

export interface SupportInput {
  /** Mensagem já mascarada. */
  message: string;
  merchant: Merchant | null;
  language: Language;
}

export interface SupportOutput {
  result: AgentResult;
  handoff: Handoff | null;
  step: DebugStep;
}

/** Caso de uso do agente Support, consumido pelo grafo da conversa. */
export interface SupportAgentPort {
  run(input: SupportInput): Promise<SupportOutput>;
}
