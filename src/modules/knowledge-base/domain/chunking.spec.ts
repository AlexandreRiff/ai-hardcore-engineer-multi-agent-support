import { describe, expect, it } from 'vitest';
import { chunkDocument, normalizeText } from './chunking.js';

describe('chunkDocument', () => {
  const paragraph = (n: number): string => `Parágrafo ${n}. ` + 'texto de exemplo '.repeat(10).trim() + '.';

  it('começa todo trecho com o título', () => {
    const chunks = chunkDocument('Get Smart', Array.from({ length: 20 }, (_, i) => paragraph(i)).join('\n\n'));
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.startsWith('Título: Get Smart\n')).toBe(true);
  });

  it('respeita o tamanho máximo', () => {
    const chunks = chunkDocument('T', Array.from({ length: 40 }, (_, i) => paragraph(i)).join('\n'), { maxChars: 400 });
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(400);
  });

  it('quebra parágrafo gigante em frases e palavras sem perder texto', () => {
    const huge = 'palavra '.repeat(500).trim();
    const chunks = chunkDocument('T', huge, { maxChars: 300, overlap: 0 });
    const words = chunks.flatMap((c) => c.split('\n').slice(1).join(' ').split(' ')).filter(Boolean);
    expect(words.length).toBe(500);
  });

  it('carrega sobreposição do trecho anterior', () => {
    const chunks = chunkDocument('T', Array.from({ length: 30 }, (_, i) => paragraph(i)).join('\n'), { maxChars: 400, overlap: 80 });
    const firstTail = chunks[0]!.slice(-30);
    expect(chunks[1]).toContain(firstTail.slice(firstTail.indexOf(' ') + 1));
  });

  it('texto curto vira um trecho só e texto vazio não vira nenhum', () => {
    expect(chunkDocument('T', 'Olá mundo.')).toEqual(['Título: T\nOlá mundo.']);
    expect(chunkDocument('T', '   \n\n ')).toEqual([]);
  });
});

describe('normalizeText', () => {
  it('colapsa espaços e linhas em branco', () => {
    expect(normalizeText('  a \t b c \n\n\n\n d ')).toBe('a b c\n\nd');
  });
});
