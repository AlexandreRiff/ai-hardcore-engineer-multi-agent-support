import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawl, fetchPage, type PageResult } from './crawler.js';

const HTTP = { timeoutMs: 5000, userAgent: 'test' };
const hits = new Map<string, number>();
let inFlight = 0;
let maxInFlight = 0;
let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? '/';
    const n = (hits.get(path) ?? 0) + 1;
    hits.set(path, n);
    if (path === '/ok') return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>ok</p>');
    if (path === '/gone') return res.writeHead(404).end();
    if (path === '/flaky') return n < 3 ? res.writeHead(503).end() : res.writeHead(200, { 'content-type': 'text/html' }).end('<p>voltou</p>');
    if (path === '/down') return res.writeHead(503).end();
    if (path === '/reset') {
      // Primeira conexão cai no meio (erro de rede); a segunda responde.
      if (n === 1) return req.socket.destroy();
      return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>de novo</p>');
    }
    if (path === '/pdf') return res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF');
    if (path === '/login') return res.writeHead(302, { location: `http://localhost:${port}/ok` }).end();
    if (path.startsWith('/slow')) {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      setTimeout(() => {
        inFlight -= 1;
        res.writeHead(200, { 'content-type': 'text/html' }).end('<p>lenta</p>');
      }, 50);
      return;
    }
    res.writeHead(500).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const url = (path: string): string => `http://127.0.0.1:${port}${path}`;

describe('fetchPage', () => {
  it('devolve o HTML de uma página 200', async () => {
    expect(await fetchPage(url('/ok'), HTTP)).toEqual({ url: url('/ok'), html: '<p>ok</p>' });
  });

  it('404 sai com o motivo, sem nova tentativa', async () => {
    expect(await fetchPage(url('/gone'), HTTP)).toEqual({ url: url('/gone'), reason: 'http_404' });
    expect(hits.get('/gone')).toBe(1);
  });

  it('refaz 5xx até a página voltar', async () => {
    expect(await fetchPage(url('/flaky'), HTTP)).toEqual({ url: url('/flaky'), html: '<p>voltou</p>' });
    expect(hits.get('/flaky')).toBe(3);
  });

  it('5xx em todas as tentativas sai com o último status', async () => {
    expect(await fetchPage(url('/down'), HTTP, 2)).toEqual({ url: url('/down'), reason: 'http_503' });
    expect(hits.get('/down')).toBe(2);
  });

  it('conteúdo que não é HTML e redirecionamento para outro host não viram página', async () => {
    expect(await fetchPage(url('/pdf'), HTTP)).toEqual({ url: url('/pdf'), reason: 'not_html' });
    expect(await fetchPage(url('/login'), HTTP)).toEqual({ url: url('/login'), reason: 'redirect_offsite' });
  });

  it('refaz erro de rede', async () => {
    expect(await fetchPage(url('/reset'), HTTP)).toEqual({ url: url('/reset'), html: '<p>de novo</p>' });
    expect(hits.get('/reset')).toBe(2);
  });

  it('erro de rede sai como network_error', async () => {
    expect(await fetchPage('http://127.0.0.1:1/nada', HTTP, 1)).toEqual({ url: 'http://127.0.0.1:1/nada', reason: 'network_error' });
  });
});

describe('crawl', () => {
  it('baixa todas as URLs sem passar do limite de concorrência', async () => {
    const pages: PageResult[] = [];
    await crawl(
      Array.from({ length: 8 }, (_, i) => url(`/slow/${i}`)),
      { ...HTTP, concurrency: 3 },
      (page) => pages.push(page),
    );
    expect(pages).toHaveLength(8);
    expect(pages.every((p) => 'html' in p)).toBe(true);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThan(1);
  });
});
