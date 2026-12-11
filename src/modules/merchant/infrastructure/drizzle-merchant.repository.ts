import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../../../shared/infrastructure/database.js';
import type { MerchantRepository } from '../application/ports.js';
import type { Decline, Merchant, Sale, Terminal } from '../domain/types.js';
import { declines, merchants, sales, terminals } from './schema.js';

/** Adaptador da porta de dados do lojista. Trocar pela API real da Getnet é um adaptador novo. */
export class DrizzleMerchantRepository implements MerchantRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<Merchant | null> {
    const [row] = await this.db.select().from(merchants).where(eq(merchants.id, id)).limit(1);
    return row ? { id: row.id, name: row.name, region: row.region } : null;
  }

  async salesOn(merchantId: string, day: string): Promise<Sale[]> {
    const rows = await this.db
      .select()
      .from(sales)
      .where(and(eq(sales.merchantId, merchantId), eq(sales.soldOn, day)))
      .orderBy(asc(sales.id));
    return rows.map((r) => ({
      soldOn: r.soldOn,
      method: r.method as Sale['method'],
      installments: r.installments,
      amountCents: r.amountCents,
      payoutOn: r.payoutOn,
      status: r.status as Sale['status'],
    }));
  }

  async terminals(merchantId: string): Promise<Terminal[]> {
    const rows = await this.db.select().from(terminals).where(eq(terminals.merchantId, merchantId)).orderBy(asc(terminals.id));
    return rows.map((r) => ({
      model: r.model,
      serial: r.serial,
      connection: r.connection as Terminal['connection'],
      status: r.status as Terminal['status'],
      lastSeenAt: r.lastSeenAt,
    }));
  }

  async declines(merchantId: string, sinceDays: number): Promise<Decline[]> {
    const rows = await this.db
      .select()
      .from(declines)
      .where(and(eq(declines.merchantId, merchantId), gte(declines.occurredAt, sql`now() - make_interval(days => ${sinceDays})`)))
      .orderBy(desc(declines.occurredAt));
    return rows.map((r) => ({
      terminalSerial: r.terminalSerial,
      occurredAt: r.occurredAt,
      amountCents: r.amountCents,
      code: r.code,
      reason: r.reason,
    }));
  }
}
