import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { CHAT_MODEL } from '../application/chat-model.port.js';
import type { TracedRequest } from '../interface/trace-id.middleware.js';
import { validateEnv, type Env } from './config.js';
import { createDatabase, DB } from './database.js';
import { OpenAiChatModel } from './openai-chat-model.js';

export const PG_POOL = Symbol('PgPool');

/** Núcleo compartilhado: config validada, log JSON, conexão do banco e porta do LLM, disponíveis para todos os módulos. */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, ignoreEnvFile: true }),
    // Log JSON (pino). Cada linha dentro de uma requisição sai com o mesmo `trace_id` do header e do corpo.
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: cfg.get('LOG_LEVEL', { infer: true }),
          autoLogging: false,
          quietReqLogger: true,
          customAttributeKeys: { reqId: 'trace_id' },
          genReqId: (req) => (req as unknown as Partial<TracedRequest>).traceId ?? randomUUID(),
        },
      }),
    }),
  ],
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService<Env, true>) => createDatabase(cfg.get('DATABASE_URL', { infer: true })),
    },
    { provide: DB, inject: [PG_POOL], useFactory: (conn: ReturnType<typeof createDatabase>) => conn.db },
    {
      provide: CHAT_MODEL,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService<Env, true>) =>
        new OpenAiChatModel({
          baseUrl: cfg.get('LLM_BASE_URL', { infer: true }),
          apiKey: cfg.get('LLM_API_KEY', { infer: true }),
          model: cfg.get('LLM_MODEL', { infer: true }),
          timeoutMs: cfg.get('LLM_TIMEOUT_MS', { infer: true }),
        }),
    },
  ],
  exports: [DB, CHAT_MODEL],
})
export class SharedModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly conn: { pool: pg.Pool }) {}
  async onApplicationShutdown(): Promise<void> {
    await this.conn.pool.end();
  }
}
