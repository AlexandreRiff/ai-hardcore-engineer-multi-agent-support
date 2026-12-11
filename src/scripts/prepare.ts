import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import { createDatabase } from '../shared/infrastructure/database.js';
import { validateEnv } from '../shared/infrastructure/config.js';
import { loadSnapshot } from '../modules/knowledge-base/infrastructure/snapshot-loader.js';
import { seedDemoMerchants } from '../modules/merchant/infrastructure/seed.js';

/** Composition root do `prepare`: migrations, seed de demonstração e carga do snapshot da base. */
async function main(): Promise<void> {
  const env = validateEnv(process.env);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  try {
    await migrate(db, { migrationsFolder: resolve('drizzle') });
    console.log(JSON.stringify({ event: 'prepare', step: 'migrations', status: 'ok' }));
    await seedDemoMerchants(db);
    console.log(JSON.stringify({ event: 'prepare', step: 'seed', status: 'ok' }));
    const kb = await loadSnapshot(db, resolve('data/kb-snapshot.json.gz'));
    console.log(JSON.stringify({ event: 'prepare', step: 'snapshot', ...kb }));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: 'prepare', status: 'failed', error: String(err) }));
  process.exit(1);
});
