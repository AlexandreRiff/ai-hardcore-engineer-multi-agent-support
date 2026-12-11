import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../src/shared/infrastructure/database.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleTicketRepository } from '../../src/modules/escalation/infrastructure/drizzle-ticket.repository.js';
import { tickets } from '../../src/modules/escalation/infrastructure/schema.js';

const TEST_DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://getnet:getnet@127.0.0.1:5432/getnet';

/** Banco real com as migrations aplicadas (idempotente). */
async function migratedDatabase() {
  const handle = createDatabase(TEST_DATABASE_URL);
  await migrate(handle.db, { migrationsFolder: 'drizzle' });
  return handle;
}

describe('chamados no Postgres real', () => {
  let handle: Awaited<ReturnType<typeof migratedDatabase>>;
  const merchantId = `e2e_${Date.now()}`;

  beforeAll(async () => {
    handle = await migratedDatabase();
  });
  afterAll(async () => {
    await handle.db.delete(tickets).where(eq(tickets.merchantId, merchantId));
    await handle.pool.end();
  });

  it('10 pedidos simultâneos abrem um único chamado', async () => {
    const repo = new DrizzleTicketRepository(handle.db);
    const results = await Promise.all(Array.from({ length: 10 }, () => repo.openOrGet(merchantId, 'pedido de atendente')));
    expect(new Set(results.map((r) => r.protocol)).size).toBe(1);
    expect(results.filter((r) => r.status === 'opened')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'existing')).toHaveLength(9);
    const rows = await handle.db.select().from(tickets).where(eq(tickets.merchantId, merchantId));
    expect(rows).toHaveLength(1);
  });

  it('novo pedido devolve o chamado aberto; depois de fechado, abre outro', async () => {
    const repo = new DrizzleTicketRepository(handle.db);
    const first = await repo.openOrGet(merchantId, 'pedido');
    expect(first.status).toBe('existing');
    await handle.db.update(tickets).set({ status: 'closed' }).where(eq(tickets.merchantId, merchantId));
    const next = await repo.openOrGet(merchantId, 'pedido');
    expect(next.status).toBe('opened');
    expect(next.protocol).not.toBe(first.protocol);
  });
});
