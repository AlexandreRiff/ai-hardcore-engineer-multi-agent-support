import { and, eq } from 'drizzle-orm';
import type { Database } from '../../../shared/infrastructure/database.js';
import type { TicketRepository, TicketView } from '../application/ports.js';
import { newProtocol } from '../domain/protocol.js';
import { tickets } from './schema.js';

/**
 * Um chamado aberto por lojista: o índice único parcial decide a corrida. Com pedidos
 * simultâneos, um insert vence e os outros caem no `ON CONFLICT DO NOTHING` e leem o aberto.
 */
export class DrizzleTicketRepository implements TicketRepository {
  constructor(private readonly db: Database) {}

  async openOrGet(merchantId: string, reason: string): Promise<TicketView> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const inserted = await this.db
        .insert(tickets)
        .values({ protocol: newProtocol(), merchantId, reason })
        .onConflictDoNothing()
        .returning({ protocol: tickets.protocol });
      if (inserted[0]) return { protocol: inserted[0].protocol, status: 'opened' };
      const [open] = await this.db
        .select({ protocol: tickets.protocol })
        .from(tickets)
        .where(and(eq(tickets.merchantId, merchantId), eq(tickets.status, 'open')))
        .limit(1);
      if (open) return { protocol: open.protocol, status: 'existing' };
      // Chamado fechado entre o insert e o select (ou colisão de protocolo): tenta de novo.
    }
    throw new Error('could not open or find ticket');
  }
}
