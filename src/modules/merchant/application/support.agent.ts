import { Inject, Injectable } from '@nestjs/common';
import { CHAT_MODEL, type ChatModelPort, type ToolCall } from '../../../shared/application/chat-model.port.js';
import type { AgentResult, DebugStep, Handoff, Language, LlmUsage } from '../../../shared/domain/agent-result.js';
import { addDays, todayInSaoPaulo } from '../domain/dates.js';
import { declineFacts, receivablesFacts, terminalFacts } from '../domain/facts.js';
import { declineProblem, terminalProblem } from '../domain/problems.js';
import { SUPPORT_TOOLS, type Day, type ToolName, type ValidatedToolCall, validateToolCall } from '../domain/tools.js';
import type { Merchant } from '../domain/types.js';
import { MERCHANT_REPOSITORY, type MerchantRepository, type SupportAgentPort, type SupportInput, type SupportOutput } from './ports.js';
import { SUPPORT_RETRY_HINT, SUPPORT_SYSTEM_PROMPT } from './support.prompt.js';

import { HELP_CENTER_URL } from '../../../shared/domain/help.js';
export { HELP_CENTER_URL };
const DECLINE_WINDOW_DAYS = 7;

const TEXT = {
  pt: {
    checked: 'Consultei os dados da sua conta Getnet.',
    unregistered: 'Não encontrei um cadastro de lojista Getnet para este usuário, então não consigo consultar dados de conta.',
    helpCenter: `Central de Ajuda Getnet: ${HELP_CENTER_URL}`,
    ask: 'Qual informação da sua conta você quer consultar: recebimento das vendas, status da maquininha ou transações recusadas?',
  },
  en: {
    checked: 'I checked your Getnet account data.',
    unregistered: 'I could not find a Getnet merchant registration for this user, so I cannot look up account data.',
    helpCenter: `Getnet Help Center: ${HELP_CENTER_URL}`,
    ask: 'Which account information do you want to check: payouts of your sales, card machine status or declined transactions?',
  },
} as const;

/**
 * Agente Support: o LLM propõe as tools por function calling; o código valida (tool conhecida,
 * schema, citação conferida), injeta o `user_id`, executa e escreve os `facts`.
 */
@Injectable()
export class SupportAgent implements SupportAgentPort {
  constructor(
    @Inject(CHAT_MODEL) private readonly llm: ChatModelPort,
    @Inject(MERCHANT_REPOSITORY) private readonly merchants: MerchantRepository,
  ) {}

  async run({ message, merchant, language }: SupportInput): Promise<SupportOutput> {
    const started = performance.now();
    const text = TEXT[language];
    const step = (extra: Record<string, unknown>, llm: LlmUsage[] = []): DebugStep => ({
      name: 'support',
      type: 'agent',
      ms: Math.round(performance.now() - started),
      llm,
      ...extra,
    });

    if (!merchant) {
      return {
        result: this.result('refused', text.unregistered, [text.helpCenter]),
        handoff: null,
        step: step({ tool: null, merchant_registered: false }),
      };
    }

    const usages: LlmUsage[] = [];
    const tools = Object.entries(SUPPORT_TOOLS).map(([name, spec]) => ({ name, ...spec }));
    const first = await this.llm.toolCalls({ system: SUPPORT_SYSTEM_PROMPT, user: message, tools });
    usages.push(first.usage);
    let { calls, rejected } = this.validate(first.calls, message);
    if (calls.length === 0 && rejected.length > 0) {
      // Chamada rejeitada (ex.: citação parafraseada): refaz uma vez com o motivo antes do caminho seguro.
      const hint = SUPPORT_RETRY_HINT(rejected.map((r) => `${r.name}: ${r.reason}`));
      const retry = await this.llm.toolCalls({ system: SUPPORT_SYSTEM_PROMPT + hint, user: message, tools });
      usages.push(retry.usage);
      ({ calls, rejected } = this.validate(retry.calls, message));
    }

    if (calls.length === 0) {
      return {
        result: { ...this.result('clarification', text.ask, []), missingInfo: text.ask },
        handoff: null,
        step: step({ tool: null, rejected }, usages),
      };
    }

    const facts: string[] = [];
    let handoff: Handoff | null = null;
    for (const call of calls) {
      const out = await this.execute(call, merchant, language);
      facts.push(...out.facts);
      handoff ??= out.handoff;
    }
    const executed = calls.map((c) => ({ name: c.name, quote_verified: true, args: c.day ? { day: c.day, day_defaulted: c.dayDefaulted } : {} }));
    return {
      result: this.result('answered', text.checked, facts),
      handoff,
      step: step({ tool: executed[0], tools: executed, rejected }, usages),
    };
  }

  private validate(proposed: ToolCall[], message: string): { calls: ValidatedToolCall[]; rejected: Array<{ name: string; reason: string }> } {
    const calls: ValidatedToolCall[] = [];
    const rejected: Array<{ name: string; reason: string }> = [];
    for (const call of proposed) {
      const v = validateToolCall(call, message);
      if (!v.ok) rejected.push({ name: v.name, reason: v.reason });
      else if (!calls.some((c) => c.name === v.call.name)) calls.push(v.call);
    }
    return { calls, rejected };
  }

  private async execute(call: ValidatedToolCall, merchant: Merchant, language: Language): Promise<{ facts: string[]; handoff: Handoff | null }> {
    const tool: ToolName = call.name;
    if (tool === 'get_receivables') {
      const day = this.resolveDay(call.day ?? 'yesterday');
      const sales = await this.merchants.salesOn(merchant.id, day);
      return { facts: receivablesFacts(sales, day, call.dayDefaulted ?? false, language), handoff: null };
    }
    if (tool === 'get_terminal_status') {
      const terminals = await this.merchants.terminals(merchant.id);
      return { facts: terminalFacts(terminals, language), handoff: terminalProblem(terminals) };
    }
    const declines = await this.merchants.declines(merchant.id, DECLINE_WINDOW_DAYS);
    return { facts: declineFacts(declines, language), handoff: declineProblem(declines) };
  }

  private resolveDay(day: Day): string {
    const today = todayInSaoPaulo();
    if (day === 'yesterday') return addDays(today, -1);
    if (day === 'tomorrow') return addDays(today, 1);
    return today;
  }

  private result(outcome: AgentResult['outcome'], prose: string, facts: string[]): AgentResult {
    return { agent: 'support', outcome, prose, facts, sources: [] };
  }
}
