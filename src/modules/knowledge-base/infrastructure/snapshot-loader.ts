import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import type { Database } from '../../../shared/infrastructure/database.js';
import { kbChunks, kbMeta } from './schema.js';

export interface SnapshotChunk {
  url: string;
  title: string;
  region: string;
  language: string;
  position: number;
  content: string;
  embedding: number[];
}

export interface Snapshot {
  version: string;
  embedding_model: string;
  dimensions: number;
  created_at: string;
  probe: { text: string; vector: number[] };
  chunks: SnapshotChunk[];
}

export function readSnapshot(file: string): Snapshot {
  return JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Snapshot;
}

const INSERT_BATCH = 200;

/** Carrega o snapshot versionado na base, só quando a versão difere da que está carregada. */
export async function loadSnapshot(
  db: Database,
  file: string,
): Promise<{ loaded: boolean; version: string; chunks: number }> {
  const snapshot = readSnapshot(file);
  const current = await db.select().from(kbMeta).where(eq(kbMeta.key, 'snapshot_version'));
  if (current[0]?.value === snapshot.version) {
    return { loaded: false, version: snapshot.version, chunks: snapshot.chunks.length };
  }
  await db.transaction(async (tx) => {
    await tx.delete(kbChunks);
    for (let i = 0; i < snapshot.chunks.length; i += INSERT_BATCH) {
      await tx.insert(kbChunks).values(
        snapshot.chunks.slice(i, i + INSERT_BATCH).map((c) => ({
          url: c.url,
          title: c.title,
          region: c.region,
          language: c.language,
          position: c.position,
          content: c.content,
          embedding: c.embedding,
        })),
      );
    }
    for (const [key, value] of [
      ['snapshot_version', snapshot.version],
      ['embedding_model', snapshot.embedding_model],
    ] as const) {
      await tx
        .insert(kbMeta)
        .values({ key, value })
        .onConflictDoUpdate({ target: kbMeta.key, set: { value, updatedAt: new Date() } });
    }
  });
  return { loaded: true, version: snapshot.version, chunks: snapshot.chunks.length };
}
