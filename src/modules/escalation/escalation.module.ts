import { Module } from '@nestjs/common';
import { DB, type Database } from '../../shared/infrastructure/database.js';
import { TICKET_REPOSITORY } from './application/ports.js';
import { DrizzleTicketRepository } from './infrastructure/drizzle-ticket.repository.js';

@Module({
  providers: [{ provide: TICKET_REPOSITORY, useFactory: (db: Database) => new DrizzleTicketRepository(db), inject: [DB] }],
  exports: [TICKET_REPOSITORY],
})
export class EscalationModule {}
