import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { AgentResult, DebugStep, Handoff, Language, Outcome } from '../../../shared/domain/agent-result.js';
import { HELP_CENTER_URL } from '../../../shared/domain/help.js';
import type { TicketRepository, TicketView } from '../../escalation/index.js';
import type { KnowledgeAgent } from '../../knowledge-base/index.js';
import type { Merchant, SupportAgentPort } from '../../merchant/index.js';
import type { RoutingDecision, Step } from '../domain/routing.js';
import type { PersonalityAgent } from './personality.agent.js';
import type { RouterAgent } from './router.agent.js';

const concat = <T>() => ({ reducer: (a: T[], b: T[]) => a.concat(b), default: () => [] as T[] });

/** Estado compartilhado: o único canal de comunicação entre os agentes. */
export const ConversationState = Annotation.Root({
  message: Annotation<string>,
  userId: Annotation<string>,
  merchant: Annotation<Merchant | null>,
  language: Annotation<Language>,
  cardWarning: Annotation<boolean>,
  decision: Annotation<RoutingDecision | null>,
  results: Annotation<AgentResult[]>(concat<AgentResult>()),
  handoff: Annotation<Handoff | null>,
  ticket: Annotation<TicketView | null>,
  steps: Annotation<DebugStep[]>(concat<DebugStep>()),
  executed: Annotation<string[]>(concat<string>()),
  answer: Annotation<string>,
  outcome: Annotation<Outcome>,
});
export type ConversationStateT = typeof ConversationState.State;

export interface GraphDeps {
  router: RouterAgent;
  knowledge: KnowledgeAgent;
  support: SupportAgentPort;
  personality: PersonalityAgent;
  tickets: TicketRepository;
}

const FIRST_STEP: Record<Step, string> = {
  knowledge_kb: 'kb_agent',
  knowledge_web: 'web_agent',
  support: 'support_agent',
  knowledge_help: 'help_agent',
  human: 'human_agent',
  praise: 'canned_agent',
  complaint: 'canned_agent',
  clarify: 'canned_agent',
  refuse: 'canned_agent',
};

/**
 * Grafo da orquestração: Router → plano → agentes → Personality.
 * Nenhum agente chama outro; as arestas condicionais leem plano e `handoff` do estado.
 */
export function buildConversationGraph(deps: GraphDeps) {
  const region = (s: ConversationStateT) => s.merchant?.region ?? 'br';

  return new StateGraph(ConversationState)
    .addNode('router_agent', async (s) => {
      const { decision, step } = await deps.router.run(s.message, s.userId);
      return { decision, steps: [step], executed: ['router'] };
    })
    .addNode('kb_agent', async (s) => {
      const out = await deps.knowledge.answerSite({ question: s.message, language: s.language, region: region(s), mode: 'kb' });
      return { results: [out.result], steps: [out.step], executed: ['knowledge_kb'] };
    })
    .addNode('web_agent', async (s) => {
      const out = await deps.knowledge.answerWeb({ message: s.message, language: s.language });
      return { results: [out.result], steps: [out.step], executed: ['knowledge_web'] };
    })
    .addNode('support_agent', async (s) => {
      const out = await deps.support.run({ message: s.message, merchant: s.merchant, language: s.language });
      return { results: [out.result], handoff: out.handoff, steps: [out.step], executed: ['support'] };
    })
    .addNode('help_agent', async (s) => {
      const out = await deps.knowledge.answerSite({
        question: s.handoff!.topic,
        language: s.language,
        region: region(s),
        mode: 'help',
        name: 'knowledge_help',
      });
      const step = { ...out.step, handoff: s.handoff };
      // Sem passo de ajuda encontrado, o resultado do Support já responde: não soma um "não encontrei".
      return { results: out.result.outcome === 'answered' ? [out.result] : [], steps: [step], executed: ['knowledge_help'] };
    })
    .addNode('kb_followup_agent', async (s) => {
      const topic = s.decision!.productPart!;
      const out = await deps.knowledge.answerSite({ question: topic, language: s.language, region: region(s), mode: 'kb' });
      const step = { ...out.step, handoff: { topic, reason: 'product_question' } };
      return { results: [out.result], steps: [step], executed: ['knowledge_kb'] };
    })
    .addNode('human_agent', async (s) => {
      const started = Date.now();
      const r = await humanResult(s, deps.tickets);
      return {
        results: [r.result],
        ticket: r.ticket,
        steps: [{ name: 'human', type: 'tool', ms: Date.now() - started, ticket: r.ticket?.status ?? null, confirmed: s.decision!.humanConfirmed }],
        executed: ['human'],
      };
    })
    .addNode('canned_agent', async (s) => ({ results: [cannedResult(s.decision!.plan[0], s.language)], executed: [s.decision!.plan[0]] }))
    .addNode('personality_agent', async (s) => {
      const outcome = finalOutcome(s);
      const { answer, step } = await deps.personality.compose({
        language: s.language,
        outcome,
        results: s.results,
        message: s.message,
        cardWarning: s.cardWarning,
        templateOnly: s.decision?.decidedBy === 'rule' && s.decision.route === 'unsafe',
      });
      return { answer, outcome, steps: [step], executed: ['personality'] };
    })
    .addEdge(START, 'router_agent')
    .addConditionalEdges('router_agent', (s) => FIRST_STEP[s.decision!.plan[0]], [
      'kb_agent',
      'web_agent',
      'support_agent',
      'human_agent',
      'canned_agent',
    ])
    .addConditionalEdges('support_agent', nextAfterSupport, ['help_agent', 'kb_followup_agent', 'personality_agent'])
    .addEdge('kb_agent', 'personality_agent')
    .addEdge('web_agent', 'personality_agent')
    .addEdge('help_agent', 'personality_agent')
    .addEdge('kb_followup_agent', 'personality_agent')
    .addEdge('human_agent', 'personality_agent')
    .addEdge('canned_agent', 'personality_agent')
    .addEdge('personality_agent', END)
    .compile();
}

/** Aresta condicional: segue o plano só se o próximo passo existe e o dado para ele foi preenchido. */
export function nextAfterSupport(s: Pick<ConversationStateT, 'decision' | 'handoff'>): string {
  const next = s.decision?.plan[1];
  // A tool mostrou um problema (handoff preenchido pelo código): a ajuda roda mesmo se o Router planejou só ["support"].
  if ((next === 'knowledge_help' || next === undefined) && s.handoff) return 'help_agent';
  if (next === 'knowledge_kb' && s.decision?.productPart) return 'kb_followup_agent';
  return 'personality_agent';
}

async function humanResult(s: ConversationStateT, tickets: TicketRepository): Promise<{ result: AgentResult; ticket: TicketView | null }> {
  const pt = s.language === 'pt';
  if (!s.merchant) {
    return {
      ticket: null,
      result: {
        agent: 'human',
        outcome: 'not_found',
        prose: pt
          ? 'Não encontrei um cadastro de lojista para este acesso, então não consigo abrir um chamado. Fale com a Getnet pela Central de Ajuda.'
          : "I couldn't find a merchant account for this access, so I can't open a ticket. Please reach Getnet through the Help Center.",
        facts: [HELP_CENTER_URL],
        sources: [],
      },
    };
  }
  if (!s.decision!.humanConfirmed) {
    return {
      ticket: null,
      result: {
        agent: 'human',
        outcome: 'clarification',
        prose: pt ? 'Posso abrir um chamado com um atendente humano para você.' : 'I can open a ticket with a human agent for you.',
        facts: [],
        sources: [],
        missingInfo: pt ? 'Quer que eu abra o chamado?' : 'Would you like me to open the ticket?',
      },
    };
  }
  const ticket = await tickets.openOrGet(s.merchant.id, 'written_request');
  const fact = pt
    ? `Protocolo do chamado: ${ticket.protocol}.`
    : `Ticket protocol: ${ticket.protocol}.`;
  const prose =
    ticket.status === 'opened'
      ? pt
        ? 'Abri um chamado e um atendente vai entrar em contato.'
        : 'I opened a ticket and a human agent will contact you.'
      : pt
        ? 'Você já tem um chamado aberto; um atendente vai entrar em contato.'
        : 'You already have an open ticket; a human agent will contact you.';
  return { ticket, result: { agent: 'human', outcome: 'handoff', prose, facts: [fact], sources: [] } };
}

function cannedResult(step: Step, language: Language): AgentResult {
  const pt = language === 'pt';
  const base = { agent: step, facts: [] as string[], sources: [] };
  switch (step) {
    case 'praise':
      return {
        ...base,
        outcome: 'answered',
        prose: pt ? 'Obrigado pelo elogio! Ficamos felizes em ajudar o seu negócio.' : 'Thank you for the kind words! We are happy to help your business.',
      };
    case 'complaint':
      return {
        ...base,
        outcome: 'answered',
        prose: pt
          ? 'Sentimos muito pela experiência. Sua opinião é importante para nós. Conte qual é o problema que eu ajudo a resolver, ou peça um atendente humano.'
          : 'We are sorry about your experience. Your feedback matters to us. Tell me what the problem is and I will help, or ask for a human agent.',
      };
    case 'refuse':
      return {
        ...base,
        outcome: 'refused',
        prose: pt
          ? 'Não posso ajudar com esse pedido. Posso ajudar com produtos Getnet, suas vendas, recebíveis e maquininhas.'
          : "I can't help with that request. I can help with Getnet products, your sales, receivables and card machines.",
      };
    default:
      return {
        ...base,
        outcome: 'clarification',
        prose: pt ? 'Olá! Sou o assistente da Getnet.' : "Hi! I'm Getnet's assistant.",
        missingInfo: pt
          ? 'Como posso ajudar: produtos, vendas e recebíveis, maquininha ou outra dúvida?'
          : 'How can I help: products, sales and receivables, your card machine or something else?',
      };
  }
}

/** Desfecho final pela prioridade: recusa de segurança > chamado > pergunta > resposta > não encontrado > recusa. */
export function finalOutcome(s: Pick<ConversationStateT, 'decision' | 'results'>): Outcome {
  if (s.decision?.route === 'unsafe') return 'refused';
  const outs = new Set(s.results.map((r) => r.outcome));
  for (const o of ['handoff', 'clarification', 'answered', 'not_found', 'refused'] as Outcome[]) if (outs.has(o)) return o;
  return 'not_found';
}
