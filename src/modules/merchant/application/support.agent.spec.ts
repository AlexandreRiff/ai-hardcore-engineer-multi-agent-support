import { describe, expect, it, vi } from 'vitest';
import type { ChatModelPort, ToolCall } from '../../../shared/application/chat-model.port.js';
import { saoPauloInstant } from '../domain/dates.js';
import type { MerchantRepository } from './ports.js';
import { HELP_CENTER_URL, SupportAgent } from './support.agent.js';

const usage = { model: 'fake', input_tokens: 1, output_tokens: 1, attempts: 1 };
const merchant = { id: 'm1', name: 'Loja', region: 'br' };

function fakeLlm(...responses: ToolCall[][]): ChatModelPort & { toolCalls: ReturnType<typeof vi.fn> } {
  const toolCalls = vi.fn();
  for (const calls of responses) toolCalls.mockResolvedValueOnce({ calls, usage });
  return { structured: vi.fn(), toolCalls } as never;
}

const repo: MerchantRepository = {
  findById: async () => merchant,
  salesOn: vi.fn(async () => [
    { soldOn: '2026-12-07', method: 'debit' as const, installments: 1, amountCents: 1000, payoutOn: '2026-12-08', status: 'scheduled' as const },
  ]),
  terminals: async () => [
    { model: 'Get Smart', serial: 'GS-1', connection: 'wifi' as const, status: 'offline' as const, lastSeenAt: saoPauloInstant('2026-12-08', '10:00') },
  ],
  declines: async () => [],
};

describe('SupportAgent', () => {
  it('lojista sem cadastro: recusa com a Central de Ajuda, sem chamar o LLM', async () => {
    const llm = fakeLlm();
    const out = await new SupportAgent(llm, repo).run({ message: 'quando cai o dinheiro?', merchant: null, language: 'pt' });
    expect(out.result.outcome).toBe('refused');
    expect(out.result.facts.join(' ')).toContain(HELP_CENTER_URL);
    expect(llm.toolCalls).not.toHaveBeenCalled();
  });

  it('executa a tool validada e marca o handoff quando a maquininha está offline', async () => {
    const llm = fakeLlm([{ name: 'get_terminal_status', args: { quote: 'maquina nao liga' } }]);
    const out = await new SupportAgent(llm, repo).run({ message: 'minha maquina nao liga', merchant, language: 'pt' });
    expect(out.result.outcome).toBe('answered');
    expect(out.result.facts[0]).toContain('Get Smart (GS-1): offline');
    expect(out.handoff).toEqual({ topic: 'maquininha Get Smart não conecta Wi-Fi', reason: 'terminal_offline' });
    expect(out.step.tool).toEqual({ name: 'get_terminal_status', quote_verified: true, args: {} });
  });

  it('citação inventada: refaz uma vez e, sem citação válida, pede o dado em vez de agir', async () => {
    const llm = fakeLlm(
      [{ name: 'get_receivables', args: { day: null, quote: 'when is my payout' } }],
      [{ name: 'get_receivables', args: { day: null, quote: 'payout please' } }],
    );
    const out = await new SupportAgent(llm, repo).run({ message: 'oi', merchant, language: 'en' });
    expect(llm.toolCalls).toHaveBeenCalledTimes(2);
    expect(out.result.outcome).toBe('clarification');
    expect(out.result.missingInfo).toBeTruthy();
    expect(repo.salesOn).not.toHaveBeenCalled();
  });

  it('nenhuma tool proposta: pergunta sem refazer', async () => {
    const llm = fakeLlm([]);
    const out = await new SupportAgent(llm, repo).run({ message: 'oi', merchant, language: 'pt' });
    expect(llm.toolCalls).toHaveBeenCalledTimes(1);
    expect(out.result.outcome).toBe('clarification');
  });

  it('o dia dos recebíveis vem da mensagem e o user_id vem do cadastro', async () => {
    const llm = fakeLlm([{ name: 'get_receivables', args: { day: 'today', quote: 'vendas de ontem', user_id: 'outro' } }]);
    const out = await new SupportAgent(llm, repo).run({ message: 'qnd cai as vendas de ontem', merchant, language: 'pt' });
    expect(out.result.outcome).toBe('answered');
    expect(repo.salesOn).toHaveBeenCalledWith('m1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(out.step.tool).toMatchObject({ args: { day: 'yesterday', day_defaulted: false } });
  });
});
