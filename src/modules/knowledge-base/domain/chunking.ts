/**
 * Fatiamento de documentos em trechos para o RAG. Regra pura, sem bibliotecas.
 *
 * Cada trecho começa com `Título: <título>` porque a busca textual (`tsvector`) só enxerga o
 * conteúdo: sem o título, um trecho do meio da página perde o nome do produto.
 */
export interface ChunkOptions {
  /** Tamanho máximo do trecho, com o cabeçalho de título. */
  maxChars: number;
  /** Quantos caracteres do fim do trecho anterior abrem o próximo, para não cortar contexto. */
  overlap: number;
}

const DEFAULTS: ChunkOptions = { maxChars: 900, overlap: 120 };

export function normalizeText(text: string): string {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[\t  ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Quebra um bloco grande em frases e, se ainda for grande, em palavras. */
function splitLarge(block: string, budget: number): string[] {
  if (block.length <= budget) return [block];
  const sentences = block.split(/(?<=[.!?;:])\s+/);
  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= budget) {
      out.push(sentence);
      continue;
    }
    let current = '';
    for (const word of sentence.split(' ')) {
      if (current && current.length + 1 + word.length > budget) {
        out.push(current);
        current = '';
      }
      current = current ? `${current} ${word}` : word.slice(0, budget);
    }
    if (current) out.push(current);
  }
  return out;
}

/** Últimos `overlap` caracteres, começando numa fronteira de palavra. */
function tail(text: string, overlap: number): string {
  if (overlap <= 0 || text.length <= overlap) return overlap > 0 ? text : '';
  const cut = text.slice(text.length - overlap);
  const space = cut.indexOf(' ');
  return space >= 0 ? cut.slice(space + 1) : cut;
}

export function chunkDocument(title: string, text: string, options: Partial<ChunkOptions> = {}): string[] {
  const { maxChars, overlap } = { ...DEFAULTS, ...options };
  const header = `Título: ${title.trim()}\n`;
  const budget = Math.max(100, maxChars - header.length);
  const pieces = normalizeText(text)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .flatMap((p) => splitLarge(p, budget));

  const bodies: string[] = [];
  let current = '';
  let currentHasNew = false;
  for (const piece of pieces) {
    const candidate = current ? `${current}\n${piece}` : piece;
    if (candidate.length <= budget) {
      current = candidate;
      currentHasNew = true;
      continue;
    }
    if (currentHasNew) bodies.push(current);
    const carried = tail(current, Math.min(overlap, budget - piece.length - 1));
    current = carried ? `${carried}\n${piece}` : piece;
    currentHasNew = true;
  }
  if (current && currentHasNew) bodies.push(current);
  return bodies.map((body) => `${header}${body}`);
}
