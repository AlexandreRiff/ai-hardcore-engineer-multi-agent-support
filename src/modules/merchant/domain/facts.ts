import type { Language } from '../../../shared/domain/agent-result.js';
import { formatDateTime, formatDay } from './dates.js';
import { formatBRL } from './money.js';
import type { Decline, Sale, Terminal } from './types.js';

/**
 * Formatador dos `facts` do Support. Todo valor, data e status é escrito aqui, em código;
 * a Personality pode mudar o tom ao redor, nunca estes textos.
 */

function methodLabel(sale: Sale, language: Language): string {
  if (sale.method === 'pix') return 'Pix';
  if (sale.method === 'debit') return language === 'pt' ? 'Débito' : 'Debit';
  if (sale.installments > 1) return language === 'pt' ? `Crédito parcelado em ${sale.installments}x` : `Credit in ${sale.installments} installments`;
  return language === 'pt' ? 'Crédito à vista' : 'Credit (single payment)';
}

export function receivablesFacts(sales: Sale[], day: string, dayDefaulted: boolean, language: Language): string[] {
  const pt = language === 'pt';
  const facts: string[] = [];
  if (dayDefaulted) {
    facts.push(
      pt
        ? `Como a mensagem não indicou o dia, considerei as vendas de ontem (${formatDay(day)}).`
        : `Since the message did not say which day, I used yesterday's sales (${formatDay(day)}).`,
    );
  }
  if (sales.length === 0) {
    facts.push(pt ? `Não há vendas registradas em ${formatDay(day)}.` : `There are no sales recorded on ${formatDay(day)}.`);
    return facts;
  }
  const groups = new Map<string, { sample: Sale; cents: number }>();
  for (const sale of sales) {
    const key = `${sale.method}|${sale.installments}|${sale.payoutOn}|${sale.status}`;
    const group = groups.get(key) ?? { sample: sale, cents: 0 };
    group.cents += sale.amountCents;
    groups.set(key, group);
  }
  for (const { sample, cents } of groups.values()) {
    const label = methodLabel(sample, language);
    const date = formatDay(sample.payoutOn);
    if (sample.installments > 1) {
      facts.push(
        pt
          ? `${label}: ${formatBRL(cents)}, pagos em ${sample.installments} parcelas mensais, a primeira prevista para ${date}.`
          : `${label}: ${formatBRL(cents)}, paid in ${sample.installments} monthly installments, the first one expected on ${date}.`,
      );
    } else if (sample.status === 'paid') {
      facts.push(pt ? `${label}: ${formatBRL(cents)}, já depositado em ${date}.` : `${label}: ${formatBRL(cents)}, already deposited on ${date}.`);
    } else {
      facts.push(pt ? `${label}: ${formatBRL(cents)}, depósito previsto para ${date}.` : `${label}: ${formatBRL(cents)}, deposit expected on ${date}.`);
    }
  }
  const total = sales.reduce((sum, s) => sum + s.amountCents, 0);
  facts.push(pt ? `Total das vendas de ${formatDay(day)}: ${formatBRL(total)}.` : `Total sales on ${formatDay(day)}: ${formatBRL(total)}.`);
  return facts;
}

const connectionLabel = (t: Terminal): string => (t.connection === 'wifi' ? 'Wi-Fi' : '4G');

export function terminalFacts(terminals: Terminal[], language: Language): string[] {
  const pt = language === 'pt';
  if (terminals.length === 0) return [pt ? 'Não há maquininhas cadastradas na sua conta.' : 'There are no card machines registered to your account.'];
  return terminals.map((t) => {
    const name = `${t.model} (${t.serial})`;
    if (t.status === 'online') return pt ? `${name}: online, conectada por ${connectionLabel(t)}.` : `${name}: online, connected via ${connectionLabel(t)}.`;
    const since = formatDateTime(t.lastSeenAt);
    return pt
      ? `${name}: offline, sem conexão por ${connectionLabel(t)} desde ${since}.`
      : `${name}: offline, no ${connectionLabel(t)} connection since ${since}.`;
  });
}

export function declineFacts(declines: Decline[], language: Language): string[] {
  const pt = language === 'pt';
  if (declines.length === 0) return [pt ? 'Não há transações recusadas nos últimos 7 dias.' : 'There are no declined transactions in the last 7 days.'];
  return declines.map((d) =>
    pt
      ? `${formatDateTime(d.occurredAt)}: transação de ${formatBRL(d.amountCents)} recusada com o erro ${d.code} (${d.reason}), na maquininha ${d.terminalSerial}.`
      : `${formatDateTime(d.occurredAt)}: ${formatBRL(d.amountCents)} transaction declined with error ${d.code} (${d.reason}), on card machine ${d.terminalSerial}.`,
  );
}
