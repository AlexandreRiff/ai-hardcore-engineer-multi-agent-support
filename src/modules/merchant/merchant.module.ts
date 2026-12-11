import { Module } from '@nestjs/common';
import { DB, type Database } from '../../shared/infrastructure/database.js';
import { MERCHANT_REPOSITORY, SUPPORT_AGENT } from './application/ports.js';
import { SupportAgent } from './application/support.agent.js';
import { DrizzleMerchantRepository } from './infrastructure/drizzle-merchant.repository.js';

/** Contexto do lojista: liga a própria porta ao próprio adaptador e expõe só portas. */
@Module({
  providers: [
    { provide: MERCHANT_REPOSITORY, useFactory: (db: Database) => new DrizzleMerchantRepository(db), inject: [DB] },
    { provide: SUPPORT_AGENT, useClass: SupportAgent },
  ],
  exports: [SUPPORT_AGENT, MERCHANT_REPOSITORY],
})
export class MerchantModule {}
