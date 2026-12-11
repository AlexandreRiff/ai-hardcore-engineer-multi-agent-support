import { describe, expect, it } from 'vitest';
import { quoteInMessage } from './quote.js';

describe('quoteInMessage', () => {
  const msg = 'Qero falar c um  ATENDNTE, por favor!';
  it('aceita trecho literal ignorando caixa, espaço e pontuação', () => {
    expect(quoteInMessage('qero falar c um atendnte', msg)).toBe(true);
  });
  it('rejeita paráfrase e trecho inventado', () => {
    expect(quoteInMessage('quero falar com um atendente', msg)).toBe(false);
    expect(quoteInMessage('São Paulo', msg)).toBe(false);
  });
  it('rejeita vazio e nulo', () => {
    expect(quoteInMessage('', msg)).toBe(false);
    expect(quoteInMessage(null, msg)).toBe(false);
  });
});

describe('quoteInMessage (palavras inteiras)', () => {
  it('trecho dentro de outra palavra não confere', () => {
    expect(quoteInMessage('or', "What's the weather forecast in Porto Alegre tomorrow?")).toBe(false);
    expect(quoteInMessage('Porto Alegre', "What's the weather forecast in Porto Alegre tomorrow?")).toBe(true);
  });
});
