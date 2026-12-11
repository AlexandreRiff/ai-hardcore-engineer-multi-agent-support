import type { Language } from '../../../shared/domain/agent-result.js';

export const EMBEDDER = Symbol('EmbedderPort');
export const CHUNK_SEARCH = Symbol('ChunkSearchPort');
export const WEB_SEARCH = Symbol('WebSearchPort');

export interface EmbedderPort {
  embed(texts: string[]): Promise<number[][]>;
}

export interface ChunkHit {
  id: number;
  url: string;
  title: string;
  content: string;
  score: number;
}

export interface ChunkSearchPort {
  vector(embedding: number[], regions: string[], limit: number): Promise<ChunkHit[]>;
  text(query: string, regions: string[], limit: number): Promise<ChunkHit[]>;
  count(): Promise<number>;
}

export interface WebResult {
  title: string;
  url: string;
  content: string;
}

export interface WebSearchPort {
  search(query: string, language: Language): Promise<WebResult[]>;
}
