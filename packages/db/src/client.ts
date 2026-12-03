import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;

export function createDb(url = process.env.DATABASE_URL): { db: Db; pool: pg.Pool } {
  if (!url) throw new Error('DATABASE_URL is not set');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return { db: drizzle(pool, { schema }), pool };
}

// One pool per process (Next.js dev reloads modules; keep it on globalThis).
const g = globalThis as unknown as { __newlookDb?: { db: Db; pool: pg.Pool } };

export function getDb(): Db {
  g.__newlookDb ??= createDb();
  return g.__newlookDb.db;
}
