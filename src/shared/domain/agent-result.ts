export type Language = 'pt' | 'en';
export type Outcome = 'answered' | 'clarification' | 'not_found' | 'handoff' | 'refused';

export interface Source {
  title: string;
  url: string;
  type: 'site' | 'web';
  cited_text: string;
}

/** Resultado estruturado de um agente: `prose` pode ser reescrito pela Personality; `facts` não. */
export interface AgentResult {
  agent: string;
  outcome: Outcome;
  prose: string;
  facts: string[];
  sources: Source[];
  missingInfo?: string | null;
}

/** Passagem tipada de um agente para o próximo passo do plano. */
export interface Handoff {
  topic: string;
  reason: string;
}

export interface LlmUsage {
  model: string;
  input_tokens: number;
  output_tokens: number;
  attempts: number;
}

/** Passo do rastreio exposto no `debug`. Nunca contém prompt, resposta bruta nem a mensagem. */
export interface DebugStep {
  name: string;
  type: 'agent' | 'retrieval' | 'tool';
  ms: number;
  llm?: LlmUsage[];
  [key: string]: unknown;
}
