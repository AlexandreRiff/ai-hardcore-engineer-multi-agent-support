import { describe, expect, it } from 'vitest';
import { coverage, findCopies, planChunks, removeTemplateLines } from './ingestion-plan.js';

const steps = 'Quando ocorre: no momento da transação. 1. Clique na tecla de Função. 2. Insira o número 38. 3. Selecione Inicialização.';

describe('planChunks (nenhuma página removida)', () => {
  it('páginas com o mesmo texto e títulos diferentes ficam todas na base', () => {
    const pages = [
      { url: 'u/erro-adq-4-23/', title: 'Erro ADQ 4-23: falha na transação', text: steps },
      { url: 'u/erro-adq-4-27/', title: 'Erro ADQ 4-27: erro na comunicação', text: steps },
      { url: 'u/erro-adq-4-91/', title: 'Erro ADQ 4-91: erro na aprovação da venda', text: steps },
    ];
    const { chunks } = planChunks(pages);
    expect(new Set(chunks.map((c) => c.url))).toEqual(new Set(pages.map((p) => p.url)));
    expect(chunks.find((c) => c.url === 'u/erro-adq-4-91/')!.content).toMatch(/^Título: Erro ADQ 4-91/);
  });

  it('trechos repetidos entram uma vez só, mas a página repetida mantém o primeiro trecho', () => {
    const text = Array.from({ length: 3 }, (_, i) => `Bloco ${i}: ${'conteúdo da landing page '.repeat(30)}`).join('\n\n');
    const { chunks } = planChunks([
      { url: 'u/a/', title: 'Página A', text },
      { url: 'u/a-copia/', title: 'Página B', text },
    ]);
    const perPage = (url: string) => chunks.filter((c) => c.url === url).length;
    expect(perPage('u/a/')).toBeGreaterThan(1);
    expect(perPage('u/a-copia/')).toBe(1);
  });

  it('extração vazia é reportada, não some em silêncio', () => {
    expect(planChunks([{ url: 'u/vazia/', title: 'Vazia', text: '' }]).empty).toEqual([{ url: 'u/vazia/', reason: 'empty_extraction' }]);
  });
});

describe('coverage', () => {
  it('falha de download é falha; 404 na origem é ausência registrada', () => {
    const chunks = [{ url: 'u/ok/', title: 't', position: 0, content: 'Título: t\nx' }];
    const r = coverage(['u/ok/', 'u/caiu/', 'u/sumiu/', 'u/login/'], chunks, [
      { url: 'u/caiu/', reason: 'network_error' },
      { url: 'u/sumiu/', reason: 'http_404' },
      { url: 'u/login/', reason: 'redirect_offsite' },
    ]);
    expect(r).toMatchObject({ expected: 4, ingested: 1 });
    expect(r.failures).toEqual([{ url: 'u/caiu/', reason: 'network_error' }]);
    expect(r.gone_at_source).toEqual([
      { url: 'u/sumiu/', reason: 'http_404' },
      { url: 'u/login/', reason: 'redirect_offsite' },
    ]);
  });
});

describe('findCopies (cópia exata de outra página da base)', () => {
  const base = { url: 'https://s/link-de-pagamento/', title: 'Link', text: 'Venda pelo WhatsApp com o link.\nPix, débito e crédito.', source: 'br', canonical: null };
  it('canônica na base e mesmo texto: é cópia', () => {
    const copy = { ...base, url: 'https://s/pagamentos-pelo-whatsapp/', canonical: 'https://s/link-de-pagamento/' };
    expect(findCopies([base, copy]).get(copy.url)).toBe(base.url);
  });
  it('texto diferente não é cópia, mesmo com a etiqueta canônica', () => {
    const other = { ...base, url: 'https://s/artigo/', canonical: 'https://s/link-de-pagamento/', text: `${base.text}\nConteúdo só do artigo.` };
    expect(findCopies([base, other]).size).toBe(0);
  });
  it('canônica fora da base não é cópia', () => {
    const orphan = { ...base, url: 'https://s/aluguel/', canonical: 'https://s/maquininha/aluguel/' };
    expect(findCopies([orphan]).size).toBe(0);
  });
});

describe('removeTemplateLines', () => {
  const cta = 'Adquira agora e venda mais com a maquininha!';
  const steps = 'Clique na tecla de Função e insira o número 38.';
  const pages = Array.from({ length: 20 }, (_, i) => ({
    url: `https://s/p${i}/`,
    title: `P${i}`,
    source: 'br',
    text: [`Conteúdo próprio e exclusivo da página número ${i}, com detalhes do produto, prazos e condições.`, cta, ...(i < 3 ? [steps] : [])].join('\n'),
  }));
  it('remove a linha que se repete em boa parte das páginas da fonte', () => {
    const { pages: out, templates } = removeTemplateLines(pages);
    expect(templates.map((t) => t.line)).toEqual([cta.toLowerCase()]);
    expect(out.every((p) => !p.text.includes(cta))).toBe(true);
  });
  it('mantém conteúdo compartilhado por poucas páginas', () => {
    const { pages: out } = removeTemplateLines(pages);
    expect(out.filter((p) => p.text.includes(steps))).toHaveLength(3);
  });
  it('página que ficaria vazia mantém o texto original', () => {
    const onlyTemplate = { url: 'https://s/so-cta/', title: 'CTA', source: 'br', text: cta };
    const { pages: out } = removeTemplateLines([...pages, onlyTemplate]);
    expect(out.find((p) => p.url === onlyTemplate.url)!.text).toBe(cta);
  });
});

describe('coverage com cópias', () => {
  it('cópia de página ingerida não é falha', () => {
    const chunks = [{ url: 'u/original/', title: 't', position: 0, content: 'Título: t\nx' }];
    const r = coverage(['u/original/', 'u/copia/'], chunks, [{ url: 'u/copia/', reason: 'copy_of:u/original/' }]);
    expect(r.copies).toEqual([{ url: 'u/copia/', copy_of: 'u/original/' }]);
    expect(r.failures).toEqual([]);
  });
});
