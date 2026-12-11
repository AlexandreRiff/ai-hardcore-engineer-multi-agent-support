import { sql } from 'drizzle-orm';
import { pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Chamados de atendimento humano. `merchant_id` não tem FK para `merchants`:
 * o contexto de escalonamento não depende das tabelas do contexto do lojista.
 * O índice único parcial garante um chamado aberto por lojista, inclusive com pedidos simultâneos.
 */
export const tickets = pgTable(
  'tickets',
  {
    id: serial('id').primaryKey(),
    protocol: text('protocol').notNull().unique(),
    merchantId: text('merchant_id').notNull(),
    status: text('status').notNull().default('open'), // open | closed
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('tickets_one_open_per_merchant').on(t.merchantId).where(sql`status = 'open'`)],
);
