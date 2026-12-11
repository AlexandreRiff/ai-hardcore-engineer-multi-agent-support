import { date, index, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

/** Lojista. O `id` é o próprio `user_id` do contrato. */
export const merchants = pgTable('merchants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  region: text('region').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    merchantId: text('merchant_id').notNull().references(() => merchants.id, { onDelete: 'cascade' }),
    soldOn: date('sold_on').notNull(),
    method: text('method').notNull(), // debit | credit | pix
    installments: integer('installments').notNull().default(1),
    amountCents: integer('amount_cents').notNull(),
    payoutOn: date('payout_on').notNull(),
    status: text('status').notNull(), // scheduled | paid
  },
  (t) => [index('sales_merchant_sold_idx').on(t.merchantId, t.soldOn)],
);

export const terminals = pgTable('terminals', {
  id: serial('id').primaryKey(),
  merchantId: text('merchant_id').notNull().references(() => merchants.id, { onDelete: 'cascade' }),
  model: text('model').notNull(),
  serial: text('serial').notNull().unique(),
  connection: text('connection').notNull(), // wifi | 4g
  status: text('status').notNull(), // online | offline
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
});

export const declines = pgTable(
  'declines',
  {
    id: serial('id').primaryKey(),
    merchantId: text('merchant_id').notNull().references(() => merchants.id, { onDelete: 'cascade' }),
    terminalSerial: text('terminal_serial').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    code: text('code').notNull(),
    reason: text('reason').notNull(),
  },
  (t) => [index('declines_merchant_idx').on(t.merchantId, t.occurredAt)],
);
