export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
}

export type FetchText = (url: string) => Promise<string | null>;

const decode = (s: string): string =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

function blocks(xml: string, tag: 'url' | 'sitemap'): SitemapEntry[] {
  const out: SitemapEntry[] = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  for (const match of xml.matchAll(re)) {
    const body = match[1] ?? '';
    const loc = /<loc>([\s\S]*?)<\/loc>/.exec(body)?.[1];
    if (!loc) continue;
    const lastmod = /<lastmod>([\s\S]*?)<\/lastmod>/.exec(body)?.[1] ?? null;
    out.push({ loc: decode(loc), lastmod: lastmod ? decode(lastmod) : null });
  }
  return out;
}

/** Lê um sitemap ou índice de sitemaps (recursivo) e devolve as URLs de página. */
export async function readSitemap(url: string, fetchText: FetchText, depth = 0): Promise<SitemapEntry[]> {
  const xml = await fetchText(url);
  if (!xml) throw new Error(`sitemap indisponível: ${url}`);
  const children = blocks(xml, 'sitemap');
  if (children.length > 0 && depth < 3) {
    const nested = await Promise.all(children.map((c) => readSitemap(c.loc, fetchText, depth + 1)));
    return nested.flat();
  }
  return blocks(xml, 'url');
}
