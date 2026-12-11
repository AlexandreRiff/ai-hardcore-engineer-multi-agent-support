/**
 * Ingestão da base pública da Getnet: sitemaps → páginas → texto (Readability) → trechos → embeddings
 * → snapshot gzip versionado em `data/`. Roda fora do caminho da API; o `prepare` só carrega o snapshot.
 *
 * Variáveis: EMBED_BASE_URL (padrão http://ollama:11434/v1), EMBED_MODEL (padrão getnet-embed).
 */
import { createHash } from 'node:crypto';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { normalizeText } from '../modules/knowledge-base/domain/chunking.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import {
  COPY_OF,
  coverage,
  findCopies,
  planChunks,
  removeTemplateLines,
  type MissingPage,
  type SourcedPage,
} from '../modules/knowledge-base/domain/ingestion-plan.js';
import { crawl, fetchText, type PageResult } from '../modules/knowledge-base/infrastructure/ingestion/crawler.js';
import { extractPage } from '../modules/knowledge-base/infrastructure/ingestion/extractor.js';
import { readSitemap } from '../modules/knowledge-base/infrastructure/ingestion/sitemap.js';
import { LangChainEmbedder } from '../modules/knowledge-base/infrastructure/langchain-embedder.js';
import type { Snapshot, SnapshotChunk } from '../modules/knowledge-base/infrastructure/snapshot-loader.js';

interface SourcesFile {
  sources: { sitemap: string; region: string; language: string }[];
  exclude: string[];
}

const SOURCES = process.env.SOURCES_FILE ?? 'data/sources.json';
const COVERAGE = process.env.COVERAGE_FILE ?? 'data/kb-coverage.json';
const OUT = process.env.SNAPSHOT_FILE ?? 'data/kb-snapshot.json.gz';
const EMBED_BASE_URL = process.env.EMBED_BASE_URL ?? 'http://ollama:11434/v1';
const EMBED_MODEL = process.env.EMBED_MODEL ?? 'getnet-embed';
const PROBE_TEXT = 'maquininha Get Smart';
const HTTP = { concurrency: 6, timeoutMs: 20_000, userAgent: 'getnet-multiagent-ingest/1.0' };

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const round = (v: number[]): number[] => v.map((x) => Math.round(x * 1e6) / 1e6);

/** Regras do filtro que casam com a URL (vazio = página mantida). */
function excludedBy(url: string, rules: string[]): string[] {
  const path = new URL(url).pathname.toLowerCase();
  return rules.filter((rule) => path.includes(rule));
}

async function main(): Promise<void> {
  const config = JSON.parse(readFileSync(SOURCES, 'utf8')) as SourcesFile;
  const pending: { url: string; region: string; language: string; source: string }[] = [];
  const excluded: { url: string; rules: string[] }[] = [];
  const seen = new Set<string>();

  for (const source of config.sources) {
    const entries = await readSitemap(source.sitemap, (u) => fetchText(u, HTTP));
    let kept = 0;
    for (const { loc } of entries) {
      const url = loc.split('#')[0]!;
      if (seen.has(url)) continue;
      seen.add(url);
      const rules = excludedBy(url, config.exclude);
      if (rules.length > 0) {
        excluded.push({ url, rules });
        continue;
      }
      pending.push({ url, region: source.region, language: source.language, source: source.sitemap });
      kept += 1;
    }
    console.log(`[ingest] ${source.sitemap}: ${entries.length} URLs, ${kept} mantidas`);
  }

  const meta = new Map(pending.map((p) => [p.url, p]));
  let pages: SourcedPage[] = [];
  const missing: MissingPage[] = [];
  const onPage = (page: PageResult) => {
    if ('reason' in page) {
      missing.push(page);
      return;
    }
    const extracted = extractPage(page.html, page.url);
    if (extracted) pages.push({ url: page.url, source: meta.get(page.url)!.source, ...extracted });
    else missing.push({ url: page.url, reason: 'empty_extraction' });
  };
  await crawl(
    pending.map((p) => p.url),
    HTTP,
    onPage,
  );

  // Segunda passada, com menos concorrência, para as falhas transitórias (rede, 5xx, 429).
  const transient = missing.filter((m) => m.reason === 'network_error' || /^http_(5\d\d|429)$/.test(m.reason));
  if (transient.length > 0) {
    console.log(`[ingest] refazendo ${transient.length} páginas com falha transitória`);
    for (const m of transient) missing.splice(missing.indexOf(m), 1);
    await crawl(
      transient.map((m) => m.url),
      { ...HTTP, concurrency: 2 },
      onPage,
    );
  }

  // Cópia exata de outra página da base (mesma canônica e mesmo texto): o conteúdo fica na canônica.
  const copies = findCopies(pages);
  for (const [url, canonical] of copies) missing.push({ url, reason: `${COPY_OF}${canonical}` });
  pages = pages.filter((p) => !copies.has(p.url));

  // Linhas de template (chamadas de venda, artigos relacionados) saem; o conteúdo de cada página fica.
  const { pages: cleaned, templates } = removeTemplateLines(pages);
  pages = cleaned;

  // Ordem determinística: a URL mais rasa fica com o bloco repetido (a página canônica, não a cópia).
  const depth = (url: string): number => new URL(url).pathname.split('/').filter(Boolean).length;
  pages.sort((a, b) => depth(a.url) - depth(b.url) || a.url.localeCompare(b.url));

  // Corte em trechos pelo divisor oficial do LangChain: ~900 caracteres com o cabeçalho `Título:` e sobreposição de 120.
  for (const page of pages) {
    const header = `Título: ${page.title.trim()}\n`;
    const splitter = new RecursiveCharacterTextSplitter({ chunkSize: Math.max(100, 900 - header.length), chunkOverlap: 120 });
    const bodies = await splitter.splitText(normalizeText(page.text));
    page.pieces = bodies.map((body) => `${header}${body}`);
  }
  const { chunks: planned, empty } = planChunks(pages);
  missing.push(...empty);
  // Conteúdo que não é HTML (PDF, imagem) listado no sitemap não é página de texto: fica registrado, sem falhar.
  const expected = pending.map((p) => p.url).filter((u) => !missing.some((m) => m.url === u && m.reason === 'not_html'));
  const report = coverage(expected, planned, missing);
  const notHtml = missing.filter((m) => m.reason === 'not_html');
  const templateLines = templates.map((t) => ({ source: t.source, pages: t.pages, line: t.line.slice(0, 160) }));
  writeFileSync(
    COVERAGE,
    JSON.stringify({ ...report, not_html: notHtml, excluded_by_rule: excluded, template_lines: templateLines }, null, 2) + '\n',
  );
  console.log(
    `[ingest] cobertura: ${report.ingested} de ${report.expected} páginas, ${report.copies.length} cópias exatas, ` +
      `${report.gone_at_source.length} ausentes na origem, ${excluded.length} excluídas pelo filtro, ${templates.length} linhas de template, ` +
      `${report.failures.length} falhas`,
  );
  if (report.failures.length > 0) {
    // Nenhuma página pode sumir em silêncio: sem snapshot até todas entrarem.
    console.error('[ingest] páginas que não entraram na base:', report.failures);
    process.exit(1);
  }

  const drafts: Omit<SnapshotChunk, 'embedding'>[] = planned.map((c) => {
    const info = meta.get(c.url)!;
    return { url: c.url, title: c.title, region: info.region, language: info.language, position: c.position, content: c.content };
  });
  console.log(`[ingest] trechos: ${drafts.length}`);

  drafts.sort((a, b) => a.url.localeCompare(b.url) || a.position - b.position);
  const embedder = new LangChainEmbedder(EMBED_BASE_URL, EMBED_MODEL);
  const vectors = await embedder.embed(drafts.map((d) => d.content));
  const [probe] = await embedder.embed([PROBE_TEXT]);
  const chunks: SnapshotChunk[] = drafts.map((d, i) => ({ ...d, embedding: round(vectors[i]!) }));

  const version = sha(EMBED_MODEL + JSON.stringify(chunks.map((c) => [c.url, c.position, c.content]))).slice(0, 12);
  const snapshot: Snapshot = {
    version,
    embedding_model: EMBED_MODEL,
    dimensions: probe!.length,
    created_at: new Date().toISOString(),
    probe: { text: PROBE_TEXT, vector: round(probe!) },
    chunks,
  };
  const gz = gzipSync(JSON.stringify(snapshot), { level: 9 });
  writeFileSync(OUT, gz);
  console.log(`[ingest] snapshot ${version}: ${chunks.length} trechos, ${(gz.length / 1024 / 1024).toFixed(1)} MiB em ${OUT}`);
}

main().catch((err) => {
  console.error('[ingest] falhou:', err);
  process.exit(1);
});
