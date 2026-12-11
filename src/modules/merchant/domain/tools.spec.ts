import { describe, expect, it } from 'vitest';
import { dayFromMessage, validateToolCall } from './tools.js';

describe('validação das tools do Support', () => {
  const msg = 'qnd cai a grana das vendas de ontem?';

  it('aceita tool conhecida com citação que está na mensagem', () => {
    const r = validateToolCall({ name: 'get_receivables', args: { day: 'yesterday', quote: 'qnd cai a grana' } }, msg);
    expect(r).toEqual({ ok: true, call: { name: 'get_receivables', day: 'yesterday', dayDefaulted: false } });
  });

  it('rejeita tool desconhecida', () => {
    expect(validateToolCall({ name: 'delete_account', args: { quote: 'qnd cai' } }, msg)).toMatchObject({ ok: false, reason: 'unknown_tool' });
  });

  it('rejeita argumento fora do schema', () => {
    expect(validateToolCall({ name: 'get_receivables', args: { day: 'last week', quote: 'qnd cai' } }, msg)).toMatchObject({
      ok: false,
      reason: 'invalid_arguments',
    });
  });

  it('rejeita citação que não está na mensagem (o LLM não pode justificar com texto inventado)', () => {
    expect(validateToolCall({ name: 'get_terminal_status', args: { quote: 'my machine is offline' } }, 'oi')).toMatchObject({
      ok: false,
      reason: 'quote_not_in_message',
    });
    expect(validateToolCall({ name: 'get_terminal_status', args: { quote: null } }, 'oi')).toMatchObject({ ok: false });
  });

  it('o dia vem da mensagem, não do LLM; sem dia na mensagem, usa ontem e marca como padrão', () => {
    const r = validateToolCall({ name: 'get_receivables', args: { day: 'today', quote: 'quando cai meu dinheiro' } }, 'quando cai meu dinheiro?');
    expect(r).toEqual({ ok: true, call: { name: 'get_receivables', day: 'yesterday', dayDefaulted: true } });
  });

  it('"ontem" vence "hoje"', () => {
    expect(dayFromMessage('o dinheiro de ontem cai hoje?')).toBe('yesterday');
    expect(dayFromMessage('When will the money from yesterday be deposited today?')).toBe('yesterday');
    expect(dayFromMessage('vendas de hj')).toBe('today');
    expect(dayFromMessage('e amanhã?')).toBe('tomorrow');
    expect(dayFromMessage('quando cai?')).toBeNull();
  });
});
