import { describe, expect, it } from 'vitest';
import { saoPauloInstant } from './dates.js';
import { declineFacts, receivablesFacts, terminalFacts } from './facts.js';
import { declineProblem, terminalProblem } from './problems.js';
import type { Decline, Sale, Terminal } from './types.js';

const sales: Sale[] = [
  { soldOn: '2026-12-07', method: 'debit', installments: 1, amountCents: 32050, payoutOn: '2026-12-08', status: 'scheduled' },
  { soldOn: '2026-12-07', method: 'debit', installments: 1, amountCents: 14500, payoutOn: '2026-12-08', status: 'scheduled' },
  { soldOn: '2026-12-07', method: 'credit', installments: 1, amountCents: 120000, payoutOn: '2027-01-06', status: 'scheduled' },
  { soldOn: '2026-12-07', method: 'credit', installments: 3, amountCents: 90000, payoutOn: '2027-01-06', status: 'scheduled' },
  { soldOn: '2026-12-07', method: 'pix', installments: 1, amountCents: 15000, payoutOn: '2026-12-07', status: 'paid' },
];

describe('facts do Support', () => {
  it('recebíveis agrupados por meio, com valor e data escritos em código', () => {
    const facts = receivablesFacts(sales, '2026-12-07', false, 'pt');
    expect(facts[0]).toMatch(/^Débito: R\$\s465,50, depósito previsto para 08\/12\/2026\.$/);
    expect(facts.join('\n')).toMatch(/Crédito à vista: R\$\s1\.200,00, depósito previsto para 06\/01\/2027/);
    expect(facts.join('\n')).toMatch(/Crédito parcelado em 3x: R\$\s900,00, pagos em 3 parcelas mensais/);
    expect(facts.join('\n')).toMatch(/Pix: R\$\s150,00, já depositado em 07\/12\/2026/);
    expect(facts.at(-1)).toMatch(/Total das vendas de 07\/12\/2026: R\$\s2\.715,50\./);
  });

  it('em inglês, e avisa quando o dia foi o padrão', () => {
    const facts = receivablesFacts(sales, '2026-12-07', true, 'en');
    expect(facts[0]).toContain("I used yesterday's sales (07/12/2026)");
    expect(facts[1]).toMatch(/^Debit: R\$\s465,50, deposit expected on 08\/12\/2026\.$/);
  });

  it('sem vendas no dia', () => {
    expect(receivablesFacts([], '2026-12-07', false, 'pt')).toEqual(['Não há vendas registradas em 07/12/2026.']);
  });

  const terminals: Terminal[] = [
    { model: 'Get Smart', serial: 'GS-48213', connection: 'wifi', status: 'offline', lastSeenAt: saoPauloInstant('2026-12-08', '14:05') },
    { model: 'Get Clássica', serial: 'GC-30577', connection: '4g', status: 'online', lastSeenAt: saoPauloInstant('2026-12-08', '17:00') },
  ];

  it('status das maquininhas e handoff escrito pelo código', () => {
    expect(terminalFacts(terminals, 'en')).toEqual([
      'Get Smart (GS-48213): offline, no Wi-Fi connection since 08/12/2026 14:05.',
      'Get Clássica (GC-30577): online, connected via 4G.',
    ]);
    expect(terminalProblem(terminals)).toEqual({ topic: 'maquininha Get Smart não conecta Wi-Fi', reason: 'terminal_offline' });
    expect(terminalProblem([terminals[1]])).toBeNull();
  });

  const declines: Decline[] = [
    { terminalSerial: 'GC-30577', occurredAt: saoPauloInstant('2026-12-05', '15:10'), amountCents: 4500, code: 'ADQ 1-50', reason: 'erro de leitura' },
    { terminalSerial: 'GS-48213', occurredAt: saoPauloInstant('2026-12-07', '16:48'), amountCents: 8990, code: 'ADQ 4-91', reason: 'erro na aprovação da venda' },
  ];

  it('recusas com código e o handoff usa a mais recente', () => {
    expect(declineFacts(declines, 'pt')[1]).toMatch(/^07\/12\/2026 16:48: transação de R\$\s89,90 recusada com o erro ADQ 4-91 \(erro na aprovação da venda\)/);
    expect(declineProblem(declines)).toEqual({ topic: 'erro de recusa ADQ 4-91 erro na aprovação da venda', reason: 'decline_code' });
    expect(declineFacts([], 'en')).toEqual(['There are no declined transactions in the last 7 days.']);
    expect(declineProblem([])).toBeNull();
  });
});
