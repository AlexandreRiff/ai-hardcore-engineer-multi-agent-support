/** Provedor de LLM, embedding ou busca indisponível. Vira 503 com Retry-After. */
export class ProviderUnavailableError extends Error {
  constructor(readonly provider: string, options?: { cause?: unknown }) {
    super(`${provider} unavailable`, options);
    this.name = 'ProviderUnavailableError';
  }
}
