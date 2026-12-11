import type { Language } from '../../../shared/domain/agent-result.js';
import { ProviderUnavailableError } from '../../../shared/domain/errors.js';
import type { WebResult, WebSearchPort } from '../application/ports.js';

/** Adaptador do SearXNG (formato JSON habilitado no settings.yml). */
export class SearxngWebSearch implements WebSearchPort {
  constructor(private readonly baseUrl: string) {}

  async search(query: string, language: Language): Promise<WebResult[]> {
    const url = new URL('/search', this.baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('language', language === 'pt' ? 'pt-BR' : 'en-US');
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    } catch (err) {
      throw new ProviderUnavailableError('web_search', { cause: err });
    }
    if (!res.ok) throw new ProviderUnavailableError('web_search', { cause: new Error(`status ${res.status}`) });
    const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    return (data.results ?? [])
      .filter((r) => r.url && (r.content || r.title))
      .slice(0, 6)
      .map((r) => ({ title: r.title ?? r.url!, url: r.url!, content: (r.content ?? '').slice(0, 600) }));
  }
}
