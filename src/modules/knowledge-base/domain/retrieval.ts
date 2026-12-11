export interface RankedHit {
  id: number;
  url: string;
  title: string;
  content: string;
}

/** Reciprocal Rank Fusion (k=60): soma 1/(k + posição) de cada lista. */
export function rrf<T extends { id: number }>(lists: T[][], k = 60): Array<T & { score: number }> {
  const scores = new Map<number, { item: T; score: number }>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const cur = scores.get(item.id) ?? { item, score: 0 };
      cur.score += 1 / (k + rank + 1);
      scores.set(item.id, cur);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).map(({ item, score }) => ({ ...item, score }));
}

const body = (content: string) => content.replace(/^T[ií]tulo:.*\n/i, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Remove trechos de corpo repetido (depoimentos e blocos replicados entre páginas). */
export function dedupeByBody<T extends RankedHit>(hits: T[]): T[] {
  const seen = new Set<string>();
  return hits.filter((h) => {
    const key = body(h.content).slice(0, 400);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Reforça o trecho que cita todos os produtos da pergunta (comparações), sem tirar os outros. */
export function boostAllProducts<T extends RankedHit & { score: number }>(hits: T[], products: string[]): T[] {
  if (products.length < 2) return hits;
  const ps = products.map(fold);
  return hits
    .map((h) => {
      const text = fold(`${h.title} ${h.content}`);
      return ps.every((p) => text.includes(p)) ? { ...h, score: h.score + 1 } : h;
    })
    .sort((a, b) => b.score - a.score);
}

/** Código de erro de maquininha ou adquirente (ex.: "ADQ 4-91", "IDL 13"), usado como busca literal. */
export function extractErrorCodes(text: string): string[] {
  return [...new Set(text.match(/\b[A-Z]{2,4}[ -]?\d{1,3}(?:-\d{1,3})?\b/g) ?? [])];
}

export interface Entity {
  value: string;
  quote: string | null;
}

/**
 * Nenhuma entidade sem origem: separa as entidades com citação conferida das inventadas.
 * O verificador é injetado para manter o domínio puro.
 */
export function checkEntities(entities: Entity[], verify: (quote: string | null) => boolean): { ok: Entity[]; rejected: Entity[] } {
  const ok: Entity[] = [];
  const rejected: Entity[] = [];
  for (const e of entities) (verify(e.quote) ? ok : rejected).push(e);
  return { ok, rejected };
}

/**
 * Lugar faltando: a resposta depende de um lugar e nenhuma entidade do tipo lugar tem citação conferida
 * na mensagem. Vale para qualquer pergunta local (clima, horário, trânsito), sem regra por assunto.
 */
export function missingLocation(
  needed: boolean,
  entities: Array<{ type: string; quote: string | null }>,
  verify: (quote: string | null) => boolean,
): boolean {
  return needed && !entities.some((e) => e.type === 'place' && verify(e.quote));
}
