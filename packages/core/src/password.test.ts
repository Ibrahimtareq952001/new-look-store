import { hashPassword, verifyPassword } from './password';

test('argon2id hash verifies the right password only', async () => {
  const hash = await hashPassword('x-correct-horse');
  expect(hash).toMatch(/^\$argon2id\$/);
  expect(await verifyPassword(hash, 'x-correct-horse')).toBe(true);
  expect(await verifyPassword(hash, 'x-wrong-horse')).toBe(false);
});

test('a malformed hash is a failed login, not a crash', async () => {
  expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
});
