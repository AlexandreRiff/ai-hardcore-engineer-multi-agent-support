import { sql } from 'drizzle-orm';
import { customType, index, integer, pgTable, serial, text, timestamp, vector } from 'drizzle-orm/pg-core';

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** Trechos da base pública da Getnet. A coluna `tsv` é gerada pelo Postgres para a busca textual. */
export const kbChunks = pgTable(
  'kb_chunks',
  {
    id: serial('id').primaryKey(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    region: text('region').notNull(),
    language: text('language').notNull(),
    position: integer('position').notNull(),
    content: text('content').notNull(),
    tsv: tsvector('tsv').generatedAlwaysAs(sql`to_tsvector('simple', unaccent_immutable(content))`),
    embedding: vector('embedding', { dimensions: 768 }).notNull(),
  },
  (t) => [index('kb_chunks_tsv_idx').using('gin', t.tsv), index('kb_chunks_region_idx').on(t.region)],
);

/** Metadados da base carregada (versão do snapshot, modelo de embedding). */
export const kbMeta = pgTable('kb_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
