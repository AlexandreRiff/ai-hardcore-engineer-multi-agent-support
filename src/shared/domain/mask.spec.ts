import { describe, expect, it } from 'vitest';
import { luhnValid, maskSensitive } from './mask.js';

// Gerador determinístico (semente fixa) para o teste de propriedade.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
function luhnCard(rand: () => number, len: number): string {
  const body = Array.from({ length: len - 1 }, (_, i) => (i === 0 ? 4 : Math.floor(rand() * 10)));
  for (let check = 0; check < 10; check++) {
    const cand = body.join('') + check;
    if (luhnValid(cand)) return cand;
  }
  throw new Error('unreachable');
}

describe('maskSensitive', () => {
  it('propriedade: cartões válidos de 13 a 19 dígitos nunca saem inteiros e mantêm BIN e 4 finais', () => {
    const rand = rng(42);
    for (let i = 0; i < 300; i++) {
      const len = 13 + Math.floor(rand() * 7);
      const card = luhnCard(rand, len);
      const spaced = rand() > 0.5 ? card.replace(/(\d{4})(?=\d)/g, '$1 ') : card;
      const r = maskSensitive(`meu cartão ${spaced} foi recusado`);
      expect(r.text).not.toContain(card);
      expect(r.text).toContain(`${card.slice(0, 6)}******${card.slice(-4)}`);
      expect(r.masked).toContain('card');
      expect(r.cardWarning).toBe(true);
    }
  });

  it('mascara sequência longa sem Luhn, mas sem aviso', () => {
    const r = maskSensitive('pedido 1234567890123');
    expect(r.masked).toContain('card');
    expect(r.cardWarning).toBe(false);
  });

  it('mascara CPF, CNPJ, e-mail, telefone, CVV, agência e conta', () => {
    const r = maskSensitive(
      'cpf 123.456.789-09, cnpj 12.345.678/0001-90, email ana@loja.com, tel (51) 99876-5432, cvv 123, agência 1234 conta 56789-0',
    );
    expect(r.text).not.toMatch(/123\.456|12\.345|ana@|99876|cvv 123|1234 conta|56789/);
    expect(new Set(r.masked)).toEqual(new Set(['cpf', 'cnpj', 'email', 'phone', 'cvv', 'bank_account']));
  });

  it('preserva texto comum, valores e datas', () => {
    const msg = 'When will the money from yesterday sales of R$ 320,50 on 07/12 be deposited? 12x';
    expect(maskSensitive(msg).text).toBe(msg);
  });

  it('na saída, pode preservar e-mail e telefone de conteúdo público', () => {
    const r = maskSensitive('Ligue 4002-4000 ou escreva para ajuda@getnet.com.br', { keepPublicContacts: true });
    expect(r.text).toContain('4002-4000');
    expect(r.text).toContain('ajuda@getnet.com.br');
  });
});

describe('maskSensitive (sequências que não são cartão)', () => {
  it('CNPJ sem pontuação e telefone com +55 não viram cartão', () => {
    const cnpj = maskSensitive('cnpj 12345678000195');
    expect(cnpj.text).toBe('cnpj [CNPJ]');
    const tel = maskSensitive('ligue +55 11 91234-5678');
    expect(tel.text).not.toMatch(/1234|5678/);
    expect(tel.masked).toContain('phone');
    expect(tel.masked).not.toContain('card');
  });
});
