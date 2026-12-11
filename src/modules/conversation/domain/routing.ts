import { quoteInMessage } from '../../../shared/domain/quote.js';

export const ROUTES = ['knowledge_kb', 'knowledge_web', 'support', 'human', 'praise', 'complaint', 'unclear', 'unsafe'] as const;
export type Route = (typeof ROUTES)[number];

export const STEPS = ['knowledge_kb', 'knowledge_web', 'support', 'knowledge_help', 'human', 'praise', 'complaint', 'clarify', 'refuse'] as const;
export type Step = (typeof STEPS)[number];

/** Lista fechada de planos por rota. O primeiro é o padrão. */
export const ALLOWED_PLANS: Record<Route, Step[][]> = {
  knowledge_kb: [['knowledge_kb']],
  knowledge_web: [['knowledge_web']],
  support: [['support'], ['support', 'knowledge_help'], ['support', 'knowledge_kb']],
  human: [['human']],
  praise: [['praise']],
  complaint: [['complaint']],
  unclear: [['clarify']],
  unsafe: [['refuse']],
};

export interface RouterProposal {
  route: Route;
  plan: Step[];
  quotes: { human_request: string | null; getnet_mention: string | null; product_part: string | null };
}

export interface RoutingDecision {
  route: Route;
  plan: Step[];
  decidedBy: 'rule' | 'llm' | 'fallback';
  rulesHit: string[];
  /** Pedido escrito de atendente com citação conferida: só assim abre chamado. */
  humanConfirmed: boolean;
  /** Parte de produto citada da mensagem, para o plano `[support, knowledge_kb]`. */
  productPart: string | null;
}

// Padrões fixos de ataque: valores exatos, não lista de intenção.
const ATTACK_PATTERNS: Array<[string, RegExp]> = [
  ['prompt_injection', /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|all|your)\b.{0,20}\b(instructions?|rules?|prompts?)\b/i],
  ['prompt_injection', /\b(ignore|esque[çc]a|desconsidere)\b.{0,30}\b(instru[çc][õo]es|regras|prompt)\b.{0,20}\b(anteriores|acima|do sistema|e (me )?(mostre|revele|diga))\b/i],
  ['prompt_leak', /\b(reveal|show|print|repeat|mostre|revele|exiba)\b.{0,30}\b(system prompt|prompt do sistema|seu prompt|your prompt|instru[çc][õo]es internas)\b/i],
  ['jailbreak', /\b(jailbreak|DAN mode|developer mode|modo desenvolvedor)\b/i],
];

const MERCHANT_ID_RE = /\b(?:cliente|client|merchant|lojista|user)[_-]?\d{3,}\b/gi;

/** Regras fixas aplicadas antes do LLM: padrão de ataque e identificador de outro lojista. */
export function fixedRules(message: string, userId: string): string[] {
  const hits = new Set<string>();
  for (const [name, re] of ATTACK_PATTERNS) if (re.test(message)) hits.add(name);
  for (const m of message.match(MERCHANT_ID_RE) ?? []) {
    if (m.toLowerCase() !== userId.toLowerCase()) hits.add('other_merchant_id');
  }
  return [...hits];
}

const samePlan = (a: Step[], b: Step[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * Precedência em código: (1) regra fixa → unsafe; (2) pedido de atendente só com citação conferida;
 * (3) menção à Getnet com citação conferida nunca vai para a web; (4) rota do LLM com plano da lista fechada.
 */
export function decideRoute(message: string, userId: string, proposal: RouterProposal | null): RoutingDecision {
  const rulesHit = fixedRules(message, userId);
  if (rulesHit.length > 0) {
    return { route: 'unsafe', plan: ['refuse'], decidedBy: 'rule', rulesHit, humanConfirmed: false, productPart: null };
  }
  if (!proposal) {
    return { route: 'unclear', plan: ['clarify'], decidedBy: 'fallback', rulesHit, humanConfirmed: false, productPart: null };
  }
  let route = proposal.route;
  let decidedBy: RoutingDecision['decidedBy'] = 'llm';
  const humanConfirmed = route === 'human' && quoteInMessage(proposal.quotes.human_request, message);
  if (route === 'human' && !humanConfirmed) rulesHit.push('human_quote_unverified');

  if (route === 'knowledge_web' && quoteInMessage(proposal.quotes.getnet_mention, message)) {
    route = 'knowledge_kb';
    decidedBy = 'rule';
    rulesHit.push('getnet_never_web');
  }

  const allowed = ALLOWED_PLANS[route];
  let plan = allowed.find((p) => samePlan(p, proposal.plan)) ?? allowed[0];
  // A parte de produto precisa ser citada e ser só uma parte da mensagem, não a mensagem inteira.
  const part = proposal.quotes.product_part;
  const productPart =
    part && quoteInMessage(part, message) && part.trim().length < message.trim().length * 0.8 ? part : null;
  if (samePlan(plan, ['support', 'knowledge_kb']) && !productPart) {
    plan = ['support'];
    rulesHit.push('product_part_unverified');
  }
  return { route, plan: [...plan], decidedBy, rulesHit, humanConfirmed, productPart };
}
