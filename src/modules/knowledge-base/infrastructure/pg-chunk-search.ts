import { sql } from 'drizzle-orm';
import type { Database } from '../../../shared/infrastructure/database.js';
import type { ChunkHit, ChunkSearchPort } from '../application/ports.js';

/** Busca no Postgres: vetor por cosseno exato (pgvector) e texto completo sem acento. */
export class PgChunkSearch implements ChunkSearchPort {
  constructor(private readonly db: Database) {}

  async vector(embedding: number[], regions: string[], limit: number): Promise<ChunkHit[]> {
    const vec = `[${embedding.join(',')}]`;
    const res = await this.db.execute(sql`
      SELECT id, url, title, content, 1 - (embedding <=> ${vec}::vector) AS score
      FROM kb_chunks WHERE region IN ${regions}
      ORDER BY embedding <=> ${vec}::vector LIMIT ${limit}`);
    return res.rows as unknown as ChunkHit[];
  }

  async text(query: string, regions: string[], limit: number): Promise<ChunkHit[]> {
    const run = async (op: '&' | '|') => {
      const res = await this.db.execute(sql`
        -- Os termos saem do mesmo analisador do índice: "4-91" vira 4 e -91, como na coluna tsv.
        WITH q AS (
          SELECT to_tsquery('simple', string_agg(quote_literal(t.lexeme) || ':*', ${op})) AS tsq
          FROM unnest(to_tsvector('simple', unaccent_immutable(${query}))) AS t
          WHERE length(t.lexeme) > 2 OR t.lexeme ~ '^-?[0-9]+$'
        )
        SELECT id, url, title, content, ts_rank(tsv, q.tsq) AS score
        FROM kb_chunks, q WHERE q.tsq IS NOT NULL AND tsv @@ q.tsq AND region IN ${regions}
        ORDER BY score DESC LIMIT ${limit}`);
      return res.rows as unknown as ChunkHit[];
    };
    const and = await run('&');
    if (and.length >= limit) return and;
    const or = await run('|');
    const seen = new Set(and.map((h) => h.id));
    return [...and, ...or.filter((h) => !seen.has(h.id))].slice(0, limit);
  }

  async count(): Promise<number> {
    const res = await this.db.execute(sql`SELECT count(*)::int AS n FROM kb_chunks`);
    return (res.rows[0] as { n: number }).n;
  }
}
