import { Controller, Get, Inject } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../shared/infrastructure/database.js';
import { CHUNK_SEARCH, type ChunkSearchPort } from '../knowledge-base/index.js';

/** Terminus: 200 com cada indicador `up`, 503 quando algum está `down`. */
@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthCheckService) private readonly health: HealthCheckService,
    @Inject(HealthIndicatorService) private readonly indicator: HealthIndicatorService,
    @Inject(DB) private readonly db: Database,
    @Inject(CHUNK_SEARCH) private readonly chunks: ChunkSearchPort,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([() => this.database(), () => this.knowledgeBase()]);
  }

  private async database() {
    const session = this.indicator.check('database');
    try {
      await this.db.execute(sql`SELECT 1`);
      return session.up();
    } catch {
      return session.down({ reason: 'unreachable' });
    }
  }

  /** A base precisa estar carregada: sem trechos, o Knowledge só responderia `not_found`. */
  private async knowledgeBase() {
    const session = this.indicator.check('knowledge_base');
    try {
      const chunks = await this.chunks.count();
      return chunks > 0 ? session.up({ chunks }) : session.down({ chunks, reason: 'empty' });
    } catch {
      return session.down({ reason: 'unreachable' });
    }
  }
}
