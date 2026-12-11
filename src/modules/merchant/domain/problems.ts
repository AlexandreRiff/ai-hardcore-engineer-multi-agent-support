import type { Handoff } from '../../../shared/domain/agent-result.js';
import type { Decline, Terminal } from './types.js';

/**
 * Problema que pede ajuda do Knowledge. O `topic` é escrito pelo código a partir do dado da
 * tool (nunca texto livre do LLM), em português, idioma das páginas de ajuda.
 */
export function terminalProblem(terminals: Terminal[]): Handoff | null {
  const offline = terminals.find((t) => t.status === 'offline');
  if (!offline) return null;
  const connection = offline.connection === 'wifi' ? 'Wi-Fi' : '4G';
  return { topic: `maquininha ${offline.model} não conecta ${connection}`, reason: 'terminal_offline' };
}

export function declineProblem(declines: Decline[]): Handoff | null {
  const latest = [...declines].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
  if (!latest) return null;
  return { topic: `erro de recusa ${latest.code} ${latest.reason}`, reason: 'decline_code' };
}
