import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, inArray } from 'drizzle-orm';
import { createDatabase } from '../../src/shared/infrastructure/database.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleTicketRepository } from '../../src/modules/escalation/infrastructure/drizzle-ticket.repository.js';
import { tickets } from '../../src/modules/escalation/infrastructure/schema.js';
import { addDays, todayInSaoPaulo } from '../../src/modules/merchant/domain/dates.js';
import { DrizzleMerchantRepository } from '../../src/modules/merchant/infrastructure/drizzle-merchant.repository.js';
import { merchants, sales } from '../../src/modules/merchant/infrastructure/schema.js';
import { DEMO_MERCHANT_IDS, seedDemoMerchants } from '../../src/modules/merchant/infrastructure/seed.js';

const TEST_DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://getnet:getnet@127.0.0.1:5432/getnet';

/** Banco real com as migrations aplicadas (idempotente). */
async function migratedDatabase() {
  const handle = createDatabase(TEST_DATABASE_URL);
  await migrate(handle.db, { migrationsFolder: 'drizzle' });
  return handle;
}

describe('seed de demonstração no Postgres real', () => {
  let handle: Awaited<ReturnType<typeof migratedDatabase>>;
  let protocol: string | undefined;
  let openedHere = false;

  beforeAll(async () => {
    handle = await migratedDatabase();
  });
  afterAll(async () => {
    if (openedHere && protocol) await handle.db.delete(tickets).where(eq(tickets.protocol, protocol));
    await handle.pool.end();
  });

  it('rodar duas vezes não duplica dados nem apaga chamado do lojista', async () => {
    await seedDemoMerchants(handle.db);
    const ticket = await new DrizzleTicketRepository(handle.db).openOrGet('cliente1988', 'teste do seed');
    protocol = ticket.protocol;
    openedHere = ticket.status === 'opened';
    const salesBefore = await handle.db.select().from(sales).where(inArray(sales.merchantId, [...DEMO_MERCHANT_IDS]));

    await seedDemoMerchants(handle.db);

    const merchantRows = await handle.db.select().from(merchants).where(inArray(merchants.id, [...DEMO_MERCHANT_IDS]));
    const salesAfter = await handle.db.select().from(sales).where(inArray(sales.merchantId, [...DEMO_MERCHANT_IDS]));
    const ticketRows = await handle.db.select().from(tickets).where(eq(tickets.protocol, protocol));
    expect(merchantRows).toHaveLength(2);
    expect(salesAfter).toHaveLength(salesBefore.length);
    expect(ticketRows).toHaveLength(1);
  });

  it('o repositório devolve os dados do cenário relativos ao dia', async () => {
    const repo = new DrizzleMerchantRepository(handle.db);
    const yesterday = addDays(todayInSaoPaulo(), -1);
    expect(await repo.findById('cliente1988')).toEqual({ id: 'cliente1988', name: 'Padaria Sol', region: 'br' });
    expect(await repo.findById('visitante42')).toBeNull();
    const s = await repo.salesOn('cliente1988', yesterday);
    expect(s.map((x) => x.method).sort()).toEqual(['credit', 'credit', 'debit', 'debit', 'pix']);
    expect((await repo.terminals('cliente1988')).find((t) => t.status === 'offline')?.serial).toBe('GS-48213');
    const d = await repo.declines('cliente1988', 7);
    expect(d[0].code).toBe('ADQ 4-91');
    expect(await repo.salesOn('cliente2024', yesterday)).toEqual([]);
    expect(await repo.declines('cliente2024', 7)).toEqual([]);
    expect((await repo.terminals('cliente2024'))[0].status).toBe('online');
  });
});
