import { chunkDocument, normalizeText } from './chunking.js';

export interface PageText {
  url: string;
  title: string;
  text: string;
  /** Trechos já cortados por um divisor externo (cada um começando por `Título:`); sem eles, usa o fatiador do domínio. */
  pieces?: string[];
}

export interface PlannedChunk {
  url: string;
  title: string;
  position: number;
  content: string;
}

export interface MissingPage {
  url: string;
  reason: string;
}

/** Corpo do trecho sem a linha `Título:`: chave do dedupe de blocos repetidos entre páginas. */
const bodyKey = (content: string): string => normalizeText(content.slice(content.indexOf('\n') + 1)).toLowerCase();

/**
 * Fatia as páginas e remove trechos repetidos entre elas (depoimentos, banners) sem nunca remover uma página:
 * o primeiro trecho de cada página sempre fica. Páginas com o mesmo texto e títulos diferentes
 * (ex.: códigos de erro que só aparecem no título) continuam todas na base.
 * A ordem das páginas decide qual cópia de um bloco repetido fica; passe-as em ordem determinística.
 */
export function planChunks(pages: PageText[]): { chunks: PlannedChunk[]; empty: MissingPage[] } {
  const seen = new Set<string>();
  const chunks: PlannedChunk[] = [];
  const empty: MissingPage[] = [];
  for (const page of pages) {
    const pieces = page.pieces ?? chunkDocument(page.title, page.text);
    if (pieces.length === 0) {
      empty.push({ url: page.url, reason: 'empty_extraction' });
      continue;
    }
    pieces.forEach((content, position) => {
      const key = bodyKey(content);
      if (position > 0 && seen.has(key)) return;
      seen.add(key);
      chunks.push({ url: page.url, title: page.title, position, content });
    });
  }
  return { chunks, empty };
}

/** Motivos que significam "não há página do site para ingerir": registrados, mas não falham a ingestão. */
export const GONE_AT_SOURCE = new Set(['http_404', 'http_410', 'redirect_offsite']);
/** Prefixo do motivo de uma cópia exata de outra página da base (o conteúdo fica na canônica). */
export const COPY_OF = 'copy_of:';

/**
 * Cobertura: toda URL esperada precisa estar nos trechos, ser cópia exata de uma página da base
 * ou estar ausente na origem. O resto falha a ingestão.
 */
export function coverage(expected: string[], chunks: PlannedChunk[], missing: MissingPage[]) {
  const ingested = new Set(chunks.map((c) => c.url));
  const reported = new Map(missing.map((m) => [m.url, m.reason]));
  const notIngested = expected.filter((u) => !ingested.has(u)).map((url) => ({ url, reason: reported.get(url) ?? 'unknown' }));
  const goneAtSource = notIngested.filter((m) => GONE_AT_SOURCE.has(m.reason));
  const copies = notIngested
    .filter((m) => m.reason.startsWith(COPY_OF) && ingested.has(m.reason.slice(COPY_OF.length)))
    .map((m) => ({ url: m.url, copy_of: m.reason.slice(COPY_OF.length) }));
  const copyUrls = new Set(copies.map((c) => c.url));
  const failures = notIngested.filter((m) => !GONE_AT_SOURCE.has(m.reason) && !copyUrls.has(m.url));
  return { expected: expected.length, ingested: ingested.size, copies, gone_at_source: goneAtSource, failures };
}

export interface SourcedPage extends PageText {
  /** Fonte (sitemap) de onde a página veio: a frequência de template é medida dentro dela. */
  source: string;
  canonical?: string | null;
}

const lineKey = (line: string): string => line.replace(/\s+/g, ' ').trim().toLowerCase();
const stripSlash = (url: string): string => url.replace(/\/$/, '');

/**
 * Cópias exatas: a página declara outra como canônica, a canônica está na base e todas as linhas
 * da cópia existem na canônica. Só a etiqueta não basta: o texto precisa ser o mesmo.
 */
export function findCopies(pages: SourcedPage[]): Map<string, string> {
  const byUrl = new Map(pages.map((p) => [stripSlash(p.url), p]));
  const copies = new Map<string, string>();
  for (const page of pages) {
    const target = page.canonical ? byUrl.get(stripSlash(page.canonical)) : undefined;
    if (!target || target === page || (target.canonical && byUrl.get(stripSlash(target.canonical)) === page)) continue;
    const targetLines = new Set(target.text.split('\n').map(lineKey));
    if (page.text.split('\n').map(lineKey).every((l) => !l || targetLines.has(l))) copies.set(page.url, target.url);
  }
  return copies;
}

export interface TemplateLine {
  source: string;
  line: string;
  pages: number;
}

/**
 * Remove linhas de template: texto que se repete em boa parte das páginas da mesma fonte
 * (chamadas de venda, blocos de artigos relacionados) e compete com o conteúdo na busca.
 * Conteúdo compartilhado por poucas páginas (ex.: os passos comuns das páginas de códigos de erro) fica.
 * Nenhuma página fica vazia: se sobrar pouco texto, ela mantém o original.
 */
export function removeTemplateLines<T extends SourcedPage>(
  pages: T[],
  options: { minShare: number; minPages: number; minLength: number } = { minShare: 0.25, minPages: 5, minLength: 26 },
): { pages: T[]; templates: TemplateLine[] } {
  const templates: TemplateLine[] = [];
  const templateKeys = new Map<string, Set<string>>();
  for (const source of new Set(pages.map((p) => p.source))) {
    const group = pages.filter((p) => p.source === source);
    const df = new Map<string, number>();
    for (const page of group) {
      for (const key of new Set(page.text.split('\n').map(lineKey))) {
        if (key.length >= options.minLength) df.set(key, (df.get(key) ?? 0) + 1);
      }
    }
    const keys = new Set<string>();
    for (const [key, count] of df) {
      if (count >= options.minPages && count / group.length >= options.minShare) {
        keys.add(key);
        templates.push({ source, line: key, pages: count });
      }
    }
    templateKeys.set(source, keys);
  }
  const cleaned = pages.map((page) => {
    const keys = templateKeys.get(page.source)!;
    const text = page.text
      .split('\n')
      .filter((line) => !keys.has(lineKey(line)))
      .join('\n');
    return text.trim().length >= 80 ? { ...page, text } : page;
  });
  return { pages: cleaned, templates: templates.sort((a, b) => b.pages - a.pages) };
}
