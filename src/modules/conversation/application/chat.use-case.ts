import { Inject, Injectable } from '@nestjs/common';
import { maskSensitive } from '../../../shared/domain/mask.js';
import { detectLanguage } from '../../../shared/domain/language.js';
import type { DebugStep, Language, Outcome, Source } from '../../../shared/domain/agent-result.js';
import { TICKET_REPOSITORY, type TicketRepository, type TicketView } from '../../escalation/index.js';
import { KnowledgeAgent } from '../../knowledge-base/index.js';
import { MERCHANT_REPOSITORY, SUPPORT_AGENT, type MerchantRepository, type SupportAgentPort } from '../../merchant/index.js';
import { buildConversationGraph } from './conversation.graph.js';
import { PersonalityAgent } from './personality.agent.js';
import { RouterAgent } from './router.agent.js';

export interface ChatDebug {
  route: string;
  plan: string[];
  executed: string[];
  decided_by: string;
  masked: string[];
  steps: DebugStep[];
  total_ms: number;
}

export interface ChatResult {
  answer: string;
  outcome: Outcome;
  language: Language;
  sources: Source[];
  ticket: TicketView | null;
  debug: ChatDebug;
}

/** Caso de uso da conversa: máscara na borda, grafo dos agentes e máscara de novo na saída. */
@Injectable()
export class ChatUseCase {
  private readonly graph;

  constructor(
    router: RouterAgent,
    knowledge: KnowledgeAgent,
    personality: PersonalityAgent,
    @Inject(SUPPORT_AGENT) support: SupportAgentPort,
    @Inject(TICKET_REPOSITORY) tickets: TicketRepository,
    @Inject(MERCHANT_REPOSITORY) private readonly merchants: MerchantRepository,
  ) {
    this.graph = buildConversationGraph({ router, knowledge, support, personality, tickets });
  }

  async handle(input: { message: string; userId: string }): Promise<ChatResult> {
    const started = Date.now();
    const masked = maskSensitive(input.message);
    const language = detectLanguage(masked.text);
    const merchant = await this.merchants.findById(input.userId);
    const state = await this.graph.invoke({
      message: masked.text,
      userId: input.userId,
      merchant,
      language,
      cardWarning: masked.cardWarning,
      decision: null,
      handoff: null,
      ticket: null,
    });
    const answer = maskSensitive(state.answer, { keepPublicContacts: true }).text;
    const sources = dedupeSources(state.results.flatMap((r) => r.sources));
    return {
      answer,
      outcome: state.outcome,
      language,
      sources,
      ticket: state.ticket ?? null,
      debug: {
        route: state.decision?.route ?? 'unclear',
        plan: state.decision?.plan ?? [],
        executed: state.executed,
        decided_by: state.decision?.decidedBy ?? 'fallback',
        masked: masked.masked,
        steps: state.steps,
        total_ms: Date.now() - started,
      },
    };
  }
}

function dedupeSources(sources: Source[]): Source[] {
  const seen = new Set<string>();
  return sources.filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true)));
}
