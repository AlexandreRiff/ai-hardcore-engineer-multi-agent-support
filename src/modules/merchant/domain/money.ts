const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Centavos → `R$ 320,50` (o Intl usa espaço inseparável depois do símbolo). */
export function formatBRL(cents: number): string {
  return brl.format(cents / 100);
}
