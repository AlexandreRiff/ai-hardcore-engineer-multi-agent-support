import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';

/** Elementos que nunca são fonte: formulários, avisos, rodapé, menu e código. */
const NOISE_SELECTOR = '.wpcf7,form,.feedback-container,.s-information,footer,nav,script,style,noscript,svg,iframe';

/**
 * `<header>` só é ruído quando é o cabeçalho do site (tem menu). Construtores de página usam `<header>`
 * também para o banner da página, onde ficam o título principal e o subtítulo (ex.: "Erro ADQ 4-91: ...").
 */
const SITE_HEADER_HINT = 'nav,[class*=menu],[class*=navbar],[role=navigation]';

/**
 * Modais: muitos são chamadas de cadastro ("Já é cliente?"), mas alguns guardam a tabela de preços
 * e planos do produto. Remove o modal com campo de formulário ou com pouco texto; mantém o informativo.
 */
const MODAL_SELECTOR = '[id*=modal],[class*=modal]';
const MODAL_MIN_INFO_CHARS = 400;

const BLOCK_SELECTOR = 'p,h1,h2,h3,h4,h5,h6,li,br,div,tr,td,th,section,article,blockquote,dd,dt';

/** Readability às vezes descarta cards de produto e tabelas; abaixo disso, usamos o corpo limpo. */
const MIN_READABLE_CHARS = 600;
/** O corpo limpo vence quando traz linhas que o Readability perdeu e é bem mais longo. */
const BODY_GAIN_RATIO = 1.3;

export interface ExtractedPage {
  title: string;
  text: string;
  /** URL canônica declarada pela página (`<link rel=canonical>`), quando aponta para outra URL. */
  canonical: string | null;
}

const silent = new VirtualConsole();

function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*[|\-\u2013\u2014]\s*Getnet.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function removeNoise(doc: Document): void {
  for (const header of Array.from(doc.querySelectorAll('header'))) {
    if (header.querySelector(SITE_HEADER_HINT)) header.remove();
  }
  for (const el of Array.from(doc.querySelectorAll(NOISE_SELECTOR))) el.remove();
  const modals = Array.from(doc.querySelectorAll(MODAL_SELECTOR)).filter(
    (el) => !el.parentElement?.closest(MODAL_SELECTOR),
  );
  for (const modal of modals) {
    const text = (modal.textContent ?? '').replace(/\s+/g, ' ').trim();
    const hasControls = modal.querySelector('input,select,textarea,button[type=submit]') !== null;
    if (hasControls || text.length < MODAL_MIN_INFO_CHARS) modal.remove();
  }
}

/** Texto com quebras de linha nas fronteiras de bloco, para o fatiamento respeitar parágrafos. */
function blockText(root: Element): string {
  // Quebra de linha do código-fonte dentro de um texto não é parágrafo ("Get\n  Smart").
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    node.textContent = (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  for (const el of Array.from(root.querySelectorAll(BLOCK_SELECTOR))) {
    el.appendChild(root.ownerDocument.createTextNode('\n'));
  }
  return root.textContent ?? '';
}

/**
 * Linhas limpas: sem duplicatas (blocos repetidos pela página) e sem rótulos soltos de uma palavra
 * ("Open", "Fechar"). Linha de uma palavra com número fica, porque costuma ser dado (taxa, preço).
 */
function cleanLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/[\t ​ ]+/g, ' ').trim();
    if (!line) continue;
    if (!/\s/.test(line) && !/\d/.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

/** Canônica normalizada (absoluta, sem fragmento), só quando difere da própria URL. */
function canonicalOf(href: string | null, url: string): string | null {
  if (!href) return null;
  try {
    const canonical = new URL(href, url);
    canonical.hash = '';
    const strip = (u: string) => u.replace(/\/$/, '');
    return strip(canonical.toString()) === strip(url) ? null : canonical.toString();
  } catch {
    return null;
  }
}

export function extractPage(html: string, url: string): ExtractedPage | null {
  const dom = new JSDOM(html, { url, virtualConsole: silent });
  const doc = dom.window.document;
  const pageTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? doc.title ?? '';
  const canonicalHref = doc.querySelector('link[rel=canonical]')?.getAttribute('href') ?? null;
  removeNoise(doc);

  // Banner da página (título principal e subtítulo): o Readability costuma descartá-lo por tratá-lo como título.
  const h1 = doc.querySelector('h1');
  const banner = (h1?.closest('header') ?? h1)?.cloneNode(true) as Element | undefined;
  const bodyClone = doc.body?.cloneNode(true) as Element | undefined;
  const article = new Readability(doc).parse();

  let readLines: string[] = [];
  if (article?.content) {
    const fragment = new JSDOM(`<body>${article.content}</body>`, { virtualConsole: silent }).window.document.body;
    readLines = cleanLines(blockText(fragment));
  }
  const bodyLines = bodyClone ? cleanLines(blockText(bodyClone)) : [];
  dom.window.close();

  const length = (lines: string[]): number => lines.reduce((n, l) => n + l.length + 1, 0);
  const readSet = new Set(readLines.map((l) => l.toLowerCase()));
  const bodyHasMissing = bodyLines.some((l) => !readSet.has(l.toLowerCase()));
  const useBody =
    length(readLines) < MIN_READABLE_CHARS || (bodyHasMissing && length(bodyLines) > BODY_GAIN_RATIO * length(readLines));
  const chosen = useBody ? bodyLines : readLines;
  const chosenSet = new Set(chosen.map((l) => l.toLowerCase()));
  const lead = banner ? cleanLines(blockText(banner)).filter((l) => !chosenSet.has(l.toLowerCase())) : [];
  const lines = [...lead, ...chosen];

  const title = cleanTitle(pageTitle || article?.title || '');
  const text = lines.join('\n');
  if (!title || text.length < 80) return null;
  return { title, text, canonical: canonicalOf(canonicalHref, url) };
}
