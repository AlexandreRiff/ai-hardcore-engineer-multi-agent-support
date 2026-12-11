import { inArray, sql } from 'drizzle-orm';
import type { Database } from '../../../shared/infrastructure/database.js';
import { addDays, saoPauloInstant, todayInSaoPaulo } from '../domain/dates.js';
import { declines, merchants, sales, terminals } from './schema.js';

export const DEMO_MERCHANT_IDS = ['cliente1988', 'cliente2024'] as const;

/**
 * Dados de demonstração relativos ao dia do `prepare`, no fuso de São Paulo.
 * O lojista é atualizado por upsert (nunca apagado); vendas, maquininhas e recusas são recriadas.
 * Os códigos de recusa são reais e têm página de ajuda em site.getnet.com.br/get-ajuda-erros-maquininha/.
 */
export async function seedDemoMerchants(db: Database, today: string = todayInSaoPaulo()): Promise<void> {
  const yesterday = addDays(today, -1);
  const now = Date.now();
  const ids = [...DEMO_MERCHANT_IDS];

  await db.transaction(async (tx) => {
    await tx
      .insert(merchants)
      .values([
        { id: 'cliente1988', name: 'Padaria Sol', region: 'br' },
        { id: 'cliente2024', name: 'Mercado Lua', region: 'br' },
      ])
      .onConflictDoUpdate({ target: merchants.id, set: { name: sql`excluded.name`, region: sql`excluded.region` } });

    await tx.delete(sales).where(inArray(sales.merchantId, ids));
    await tx.delete(terminals).where(inArray(terminals.merchantId, ids));
    await tx.delete(declines).where(inArray(declines.merchantId, ids));

    await tx.insert(sales).values([
      // Vendas de ontem: débito D+1, crédito D+30, Pix no mesmo dia.
      { merchantId: 'cliente1988', soldOn: yesterday, method: 'debit', amountCents: 32050, payoutOn: today, status: 'scheduled' },
      { merchantId: 'cliente1988', soldOn: yesterday, method: 'debit', amountCents: 14500, payoutOn: today, status: 'scheduled' },
      { merchantId: 'cliente1988', soldOn: yesterday, method: 'credit', amountCents: 120000, payoutOn: addDays(yesterday, 30), status: 'scheduled' },
      { merchantId: 'cliente1988', soldOn: yesterday, method: 'credit', installments: 3, amountCents: 90000, payoutOn: addDays(yesterday, 30), status: 'scheduled' },
      { merchantId: 'cliente1988', soldOn: yesterday, method: 'pix', amountCents: 15000, payoutOn: yesterday, status: 'paid' },
      // Vendas de hoje.
      { merchantId: 'cliente1988', soldOn: today, method: 'debit', amountCents: 5890, payoutOn: addDays(today, 1), status: 'scheduled' },
      { merchantId: 'cliente1988', soldOn: today, method: 'pix', amountCents: 4200, payoutOn: today, status: 'paid' },
    ]);

    await tx.insert(terminals).values([
      { merchantId: 'cliente1988', model: 'Get Smart', serial: 'GS-48213', connection: 'wifi', status: 'offline', lastSeenAt: new Date(now - 3 * 3600_000) },
      { merchantId: 'cliente1988', model: 'Get Clássica', serial: 'GC-30577', connection: '4g', status: 'online', lastSeenAt: new Date(now - 2 * 60_000) },
      { merchantId: 'cliente2024', model: 'Get Smart', serial: 'GS-51990', connection: 'wifi', status: 'online', lastSeenAt: new Date(now - 60_000) },
    ]);

    await tx.insert(declines).values([
      { merchantId: 'cliente1988', terminalSerial: 'GS-48213', occurredAt: saoPauloInstant(yesterday, '16:48'), amountCents: 8990, code: 'ADQ 4-91', reason: 'erro na aprovação da venda' },
      { merchantId: 'cliente1988', terminalSerial: 'GS-48213', occurredAt: saoPauloInstant(yesterday, '10:32'), amountCents: 23000, code: 'ADQ 4-23', reason: 'falha na transação' },
      { merchantId: 'cliente1988', terminalSerial: 'GC-30577', occurredAt: saoPauloInstant(addDays(today, -3), '15:10'), amountCents: 4500, code: 'ADQ 1-50', reason: 'erro de leitura' },
    ]);
  });
}
