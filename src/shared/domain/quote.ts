const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Confere se um trecho citado pelo LLM existe na mensagem (sem diferenciar maiúscula, acento,
 * pontuação nem espaço). Não conhece nenhuma ação: só prova que o usuário escreveu aquilo.
 */
export function quoteInMessage(quote: string | null | undefined, message: string): boolean {
  if (!quote) return false;
  const q = normalize(quote);
  if (q.length < 2) return false;
  // Casa palavras inteiras: "or" não prova nada dentro de "Porto Alegre".
  return ` ${normalize(message)} `.includes(` ${q} `);
}
