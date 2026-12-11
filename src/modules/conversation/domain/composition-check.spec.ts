import { describe, expect, it } from 'vitest';
import { checkComposition, removeRepeatedSentences } from './composition-check.js';

const input = {
  facts: ['Débito: R$ 320,50, depósito previsto em 09/12/2026.'],
  prose: ['A Get Smart aceita até 12x.'],
  urls: ['https://site.getnet.com.br/get-smart/'],
  message: 'quando cai o dinheiro?',
};

describe('checkComposition', () => {
  it('aceita saída com fatos literais e números da entrada', () => {
    const out = 'Oi! Débito: R$ 320,50, depósito previsto em 09/12/2026. A Get Smart aceita até 12x. Veja https://site.getnet.com.br/get-smart/';
    expect(checkComposition(out, input).ok).toBe(true);
  });
  it('rejeita fato ausente', () => {
    expect(checkComposition('Oi! Seu dinheiro cai amanhã.', input).missingFacts).toHaveLength(1);
  });
  it('rejeita número novo e link novo', () => {
    const out = 'Débito: R$ 320,50, depósito previsto em 09/12/2026. Taxa de 2,99%. https://evil.example/x';
    const r = checkComposition(out, input);
    expect(r.newNumbers).toContain('2,99');
    expect(r.newUrls).toEqual(['https://evil.example/x']);
    expect(r.ok).toBe(false);
  });
});

describe('removeRepeatedSentences', () => {
  it('abertura igual ao início do corpo aparece uma vez só', () => {
    const r = removeRepeatedSentences(
      {
        opening: 'Entendemos que a experiência foi ruim.',
        body: 'Entendemos que a experiência foi ruim. Sua opinião é importante para nós.',
        closing: 'Conte comigo.',
      },
      [],
    );
    expect([r.opening, r.body, r.closing].join(' ')).toBe('Entendemos que a experiência foi ruim. Sua opinião é importante para nós. Conte comigo.');
  });
  it('frase do LLM que repete um fact sai; o fact fica intacto', () => {
    const facts = ['Protocolo do chamado: GN-1.'];
    const r = removeRepeatedSentences({ opening: 'Pronto!', body: 'Protocolo do chamado: GN-1.', closing: '' }, facts);
    expect(r.body).toBe('');
    expect(facts).toEqual(['Protocolo do chamado: GN-1.']);
  });
});

describe('removeRepeatedSentences (paráfrase da abertura)', () => {
  it('abertura que parafraseia o corpo sai', () => {
    const r = removeRepeatedSentences(
      {
        opening: 'Não é possível saber quem ganhou o jogo ontem com os dados disponíveis.',
        body: 'Não é possível determinar quem ganhou o jogo ontem com as informações que tenho.',
        closing: '',
      },
      [],
    );
    expect(r.opening).toBe('');
  });
  it('abertura diferente fica, e passos parecidos no corpo ficam', () => {
    const r = removeRepeatedSentences(
      { opening: 'Vamos resolver isso juntos.', body: 'Selecione a opção Inicialização. Selecione a opção Configurações.', closing: '' },
      [],
    );
    expect(r.opening).toBe('Vamos resolver isso juntos.');
    expect(r.body).toBe('Selecione a opção Inicialização. Selecione a opção Configurações.');
  });
});
