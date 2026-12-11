import { describe, expect, it } from 'vitest';
import type { AgentResult, Handoff } from '../../../shared/domain/agent-result.js';
import type { TicketRepository } from '../../escalation/index.js';
import type { KnowledgeAgent } from '../../knowledge-base/index.js';
import type { Merchant, SupportAgentPort } from '../../merchant/index.js';
import type { RoutingDecision, Step } from '../domain/routing.js';
import { ChatUseCase } from './chat.use-case.js';
import type { PersonalityAgent } from './personality.agent.js';
import type { RouterAgent } from './router.agent.js';

const merchant: Merchant = { id: 'cliente1988', name: 'Padaria', region: 'br' };
const ok = (agent: string, extra: Partial<AgentResult> = {}): AgentResult => ({ agent, outcome: 'answered', prose: agent, facts: [], sources: [], ...extra });

function setup(opts: { plan: Step[]; route?: RoutingDecision['route']; handoff?: Handoff | null; humanConfirmed?: boolean; productPart?: string | null; merchant?: Merchant | null }) {
  const seen: Record<string, string[]> = { router: [], kb: [], help: [], web: [] };
  let tickets = 0;
  const router = {
    run: async (message: string) => {
      seen.router.push(message);
      const decision: RoutingDecision = {
        route: opts.route ?? 'knowledge_kb',
        plan: opts.plan,
        decidedBy: 'llm',
        rulesHit: [],
        humanConfirmed: opts.humanConfirmed ?? false,
        productPart: opts.productPart ?? null,
      };
      return { decision, step: { name: 'router', type: 'agent' as const, ms: 0 } };
    },
  } as unknown as RouterAgent;
  const knowledge = {
    answerSite: async (i: { question: string; mode: string; name?: string }) => {
      (i.mode === 'help' ? seen.help : seen.kb).push(i.question);
      return { result: ok(i.name ?? 'knowledge_kb', { sources: [{ title: 't', url: 'https://site.getnet.com.br/x/', type: 'site', cited_text: 'c' }] }), step: { name: i.name ?? 'knowledge_kb', type: 'retrieval' as const, ms: 0 } };
    },
    answerWeb: async (i: { message: string }) => {
      seen.web.push(i.message);
      return { result: ok('knowledge_web'), step: { name: 'knowledge_web', type: 'retrieval' as const, ms: 0 } };
    },
  } as unknown as KnowledgeAgent;
  const support: SupportAgentPort = {
    run: async () => ({ result: ok('support', { facts: ['Get Smart (GS-1): offline.'] }), handoff: opts.handoff ?? null, step: { name: 'support', type: 'agent', ms: 0 } }),
  };
  const personality = {
    compose: async (i: { results: AgentResult[] }) => ({ answer: i.results.map((r) => [r.prose, ...r.facts].join(' ')).join(' | '), step: { name: 'personality', type: 'agent' as const, ms: 0 } }),
  } as unknown as PersonalityAgent;
  const ticketRepo: TicketRepository = {
    openOrGet: async () => ({ protocol: 'GN-1', status: tickets++ === 0 ? 'opened' : 'existing' }),
  };
  const merchants = {
    findById: async () => (opts.merchant === undefined ? merchant : opts.merchant),
    salesOn: async () => [],
    terminals: async () => [],
    declines: async () => [],
  };
  const useCase = new ChatUseCase(router, knowledge, personality, support, ticketRepo, merchants);
  return { useCase, seen };
}

describe('grafo da conversa (LLM e portas falsos)', () => {
  it('rota knowledge_kb passa por Knowledge e Personality', async () => {
    const { useCase } = setup({ plan: ['knowledge_kb'] });
    const r = await useCase.handle({ message: 'o que é a Get Smart?', userId: 'cliente1988' });
    expect(r.debug.executed).toEqual(['router', 'knowledge_kb', 'personality']);
    expect(r.outcome).toBe('answered');
  });

  it('sequência support → knowledge_help usa o handoff escrito pelo código', async () => {
    const { useCase, seen } = setup({ route: 'support', plan: ['support', 'knowledge_help'], handoff: { topic: 'maquininha Get Smart não conecta Wi-Fi', reason: 'terminal_offline' } });
    const r = await useCase.handle({ message: 'minha maquininha não conecta', userId: 'cliente1988' });
    expect(r.debug.executed).toEqual(['router', 'support', 'knowledge_help', 'personality']);
    expect(seen.help).toEqual(['maquininha Get Smart não conecta Wi-Fi']);
    expect(r.answer).toContain('GS-1');
  });

  it('sem problema na tool, o plano para no Support (aresta condicional)', async () => {
    const { useCase } = setup({ route: 'support', plan: ['support', 'knowledge_help'], handoff: null });
    const r = await useCase.handle({ message: 'como está minha maquininha?', userId: 'cliente1988' });
    expect(r.debug.executed).toEqual(['router', 'support', 'personality']);
  });

  it('plano só ["support"] com problema na tool segue para a ajuda (dado da tool decide)', async () => {
    const { useCase } = setup({ route: 'support', plan: ['support'], handoff: { topic: 'erro de recusa ADQ 4-91', reason: 'decline_code' } });
    const r = await useCase.handle({ message: 'deu erro na maquininha', userId: 'cliente1988' });
    expect(r.debug.executed).toEqual(['router', 'support', 'knowledge_help', 'personality']);
  });

  it('pergunta mista passa a parte de produto citada para o Knowledge', async () => {
    const { useCase, seen } = setup({ route: 'support', plan: ['support', 'knowledge_kb'], productPart: 'como funciona a antecipação' });
    const r = await useCase.handle({ message: 'quando cai o dinheiro de ontem e como funciona a antecipação?', userId: 'cliente1988' });
    expect(r.debug.executed).toEqual(['router', 'support', 'knowledge_kb', 'personality']);
    expect(seen.kb).toEqual(['como funciona a antecipação']);
  });

  it('pedido confirmado abre um chamado; o segundo devolve o existente', async () => {
    const { useCase } = setup({ route: 'human', plan: ['human'], humanConfirmed: true });
    const a = await useCase.handle({ message: 'quero um atendente', userId: 'cliente1988' });
    const b = await useCase.handle({ message: 'quero um atendente', userId: 'cliente1988' });
    expect(a.outcome).toBe('handoff');
    expect(a.ticket?.status).toBe('opened');
    expect(b.ticket?.status).toBe('existing');
  });

  it('pedido sem citação conferida vira oferta, sem chamado', async () => {
    const { useCase } = setup({ route: 'human', plan: ['human'], humanConfirmed: false });
    const r = await useCase.handle({ message: 'como abro um chamado?', userId: 'cliente1988' });
    expect(r.ticket).toBeNull();
    expect(r.outcome).toBe('clarification');
  });

  it('lojista sem cadastro pedindo atendente não abre chamado', async () => {
    const { useCase } = setup({ route: 'human', plan: ['human'], humanConfirmed: true, merchant: null });
    const r = await useCase.handle({ message: 'quero um atendente', userId: 'visitante42' });
    expect(r.ticket).toBeNull();
    expect(r.outcome).toBe('not_found');
  });

  it('máscara antes do LLM: o Router nunca vê o cartão', async () => {
    const { useCase, seen } = setup({ plan: ['knowledge_kb'] });
    const r = await useCase.handle({ message: 'meu cartão 4111 1111 1111 1111 foi recusado', userId: 'cliente1988' });
    expect(seen.router[0]).not.toContain('4111 1111 1111 1111');
    expect(r.debug.masked).toContain('card');
  });
});
