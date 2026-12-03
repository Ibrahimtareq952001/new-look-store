import { createDb } from '../client';
import { runMigrations } from '../migrate';

const { db, pool } = createDb();
await runMigrations(db);
await pool.end();
console.log('migrations applied');
