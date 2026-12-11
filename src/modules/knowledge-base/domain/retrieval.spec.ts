import { describe, expect, it } from 'vitest';
import { quoteInMessage } from '../../../shared/domain/quote.js';
import { boostAllProducts, checkEntities, dedupeByBody, extractErrorCodes, missingLocation, rrf } from './retrieval.js';

const hit = (id: number, content = `c${id}`, title = `t${id}`) => ({ id, url: `u${id}`, title, content });

describe('rrf', () => {
  it('item presente nas duas listas sobe', () => {
    const fused = rrf([[hit(1), hit(2), hit(3)], [hit(3), hit(4)]]);
    expect(fused[0].id).toBe(3);
    expect(fused.map((h) => h.id).sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('dedupeByBody', () => {
  it('remove corpo repetido com títulos diferentes', () => {
    const hits = [hit(1, 'Título: A\nDepoimento igual'), hit(2, 'Título: B\nDepoimento   igual'), hit(3, 'outro')];
    expect(dedupeByBody(hits).map((h) => h.id)).toEqual([1, 3]);
  });
});

describe('boostAllProducts', () => {
  it('reforça o trecho que cita todos os produtos', () => {
    const hits = [
      { ...hit(1, 'Get Smart tem tela touch'), score: 0.5 },
      { ...hit(2, 'Compare a Get Clássica e a Get Smart'), score: 0.1 },
    ];
    expect(boostAllProducts(hits, ['Get Classica', 'Get Smart'])[0].id).toBe(2);
  });
});

describe('extractErrorCodes', () => {
  it('extrai códigos literais', () => {
    expect(extractErrorCodes('erro de recusa ADQ 4-91 na maquininha')).toEqual(['ADQ 4-91']);
  });
});

describe('checkEntities (nenhuma entidade sem origem)', () => {
  it('rejeita cidade sem citação', () => {
    const msg = "What's the weather forecast for tomorrow?";
    const r = checkEntities(
      [
        { value: 'São Paulo', quote: null },
        { value: 'tomorrow', quote: 'tomorrow' },
      ],
      (q) => quoteInMessage(q, msg),
    );
    expect(r.rejected.map((e) => e.value)).toEqual(['São Paulo']);
    expect(r.ok.map((e) => e.value)).toEqual(['tomorrow']);
  });
});

describe('missingLocation', () => {
  const verify = (msg: string) => (q: string | null) => quoteInMessage(q, msg);
  it('pergunta local sem lugar na mensagem: falta o lugar', () => {
    expect(missingLocation(true, [{ type: 'date', quote: 'amanha' }], verify('vai chover amanha'))).toBe(true);
    expect(missingLocation(true, [{ type: 'place', quote: null }], verify('vai chover amanha'))).toBe(true);
    expect(missingLocation(true, [{ type: 'place', quote: 'São Paulo' }], verify('vai chover amanha'))).toBe(true);
  });
  it('lugar citado da mensagem, ou pergunta que não depende de lugar: segue', () => {
    expect(missingLocation(true, [{ type: 'place', quote: 'porto alegr' }], verify('previsão do tempo em porto alegr amanhã'))).toBe(false);
    expect(missingLocation(false, [], verify("What's the euro exchange rate today?"))).toBe(false);
  });
});
