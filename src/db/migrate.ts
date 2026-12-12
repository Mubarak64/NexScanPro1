import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as dotenv from 'dotenv';
import { createPool, db } from './index.ts';

dotenv.config();

async function runMigrations() {
  const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
  console.log(`Applying PostgreSQL migrations from ${migrationsFolder}...`);
  await migrate(db, { migrationsFolder });
  console.log('PostgreSQL migrations applied successfully.');
  await createPool().end();
}

runMigrations().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
