import { hashPassword } from '@newlook/core';
import { createDb } from '../client';
import { seed } from '../seed';

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.startsWith('change-me')) throw new Error(`Set ${name} in .env before seeding`);
  return v;
}

const { db, pool } = createDb();
await seed(db, {
  whatsappNumber: required('WHATSAPP_NUMBER'),
  ownerUsername: required('OWNER_USERNAME'),
  ownerPassword: required('OWNER_PASSWORD'),
  hashPassword,
});
await pool.end();
console.log('seed done');
