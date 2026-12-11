import pLimit from 'p-limit';
import pRetry from 'p-retry';

export interface CrawlOptions {
  concurrency: number;
  timeoutMs: number;
  userAgent: string;
}

export interface FetchedPage {
  url: string;
  html: string;
}

const ACCEPT = 'text/html,application/xml;q=0.9,*/*;q=0.8';
/** Falha que vale refazer: 5xx e 429 (a de rede e o timeout já chegam como erro do `fetch`). */
const isRetryableStatus = (status: number): boolean => status >= 500 || status === 429;

/** GET com timeout e uma nova tentativa. Devolve null para status diferente de 200 ou conteúdo não HTML/XML. */
export async function fetchText(url: string, options: Pick<CrawlOptions, 'timeoutMs' | 'userAgent'>): Promise<string | null> {
  try {
    return await pRetry(
      async () => {
        const res = await fetch(url, { headers: { 'user-agent': options.userAgent, accept: ACCEPT }, redirect: 'follow', signal: AbortSignal.timeout(options.timeoutMs) });
        if (isRetryableStatus(res.status)) throw new Error(`http_${res.status}`);
        if (res.status !== 200 || !/html|xml/.test(res.headers.get('content-type') ?? '')) return null;
        return await res.text();
      },
      { retries: 1, minTimeout: 1000 },
    );
  } catch {
    return null;
  }
}

export type PageResult = { url: string; html: string } | { url: string; reason: string };

/**
 * GET de uma página devolvendo o motivo quando falha: `http_<status>`, `redirect_offsite`, `not_html` ou `network_error`.
 * Refaz até `attempts` vezes em erro de rede, 5xx e 429, com espera exponencial (1 s, 2 s); 404 e 410 não são refeitos.
 */
export async function fetchPage(
  url: string,
  options: Pick<CrawlOptions, 'timeoutMs' | 'userAgent'>,
  attempts = 3,
): Promise<PageResult> {
  try {
    return await pRetry(
      async (): Promise<PageResult> => {
        const res = await fetch(url, { headers: { 'user-agent': options.userAgent, accept: ACCEPT }, redirect: 'follow', signal: AbortSignal.timeout(options.timeoutMs) });
        if (isRetryableStatus(res.status)) throw new Error(`http_${res.status}`);
        if (res.status !== 200) return { url, reason: `http_${res.status}` };
        // Redirecionamento para outro domínio (login, portal de privacidade) não é página do site.
        if (new URL(res.url).host !== new URL(url).host) return { url, reason: 'redirect_offsite' };
        if (!/html|xml/.test(res.headers.get('content-type') ?? '')) return { url, reason: 'not_html' };
        return { url, html: await res.text() };
      },
      { retries: attempts - 1, minTimeout: 1000, factor: 2 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    return { url, reason: /^http_\d+$/.test(message) ? message : 'network_error' };
  }
}

/** Baixa as páginas com concorrência limitada, chamando `onPage` com a página ou o motivo da falha. */
export async function crawl(urls: string[], options: CrawlOptions, onPage: (page: PageResult) => void): Promise<void> {
  const limit = pLimit(options.concurrency);
  await Promise.all(urls.map((url) => limit(async () => onPage(await fetchPage(url, options)))));
}
