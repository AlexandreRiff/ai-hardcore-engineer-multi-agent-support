import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/infrastructure/config.js';
import { DB, type Database } from '../../shared/infrastructure/database.js';
import { KnowledgeAgent } from './application/knowledge.agent.js';
import { CHUNK_SEARCH, EMBEDDER, WEB_SEARCH } from './application/ports.js';
import { LangChainEmbedder } from './infrastructure/langchain-embedder.js';
import { PgChunkSearch } from './infrastructure/pg-chunk-search.js';
import { SearxngWebSearch } from './infrastructure/searxng-web-search.js';

/** Contexto da base pública: liga as próprias portas aos próprios adaptadores. */
@Module({
  providers: [
    {
      provide: EMBEDDER,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService<Env, true>) =>
        new LangChainEmbedder(cfg.get('EMBED_BASE_URL', { infer: true }), cfg.get('EMBED_MODEL', { infer: true }), cfg.get('LLM_API_KEY', { infer: true })),
    },
    { provide: CHUNK_SEARCH, inject: [DB], useFactory: (db: Database) => new PgChunkSearch(db) },
    {
      provide: WEB_SEARCH,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService<Env, true>) => new SearxngWebSearch(cfg.get('SEARXNG_URL', { infer: true })),
    },
    KnowledgeAgent,
  ],
  exports: [KnowledgeAgent, CHUNK_SEARCH],
})
export class KnowledgeBaseModule {}
