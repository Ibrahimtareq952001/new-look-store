import { newSaveKey } from './save-key';

test('a save key is a UUID v4 (the server ignores anything else), new each time', () => {
  const a = newSaveKey();
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(newSaveKey()).not.toBe(a);
});
