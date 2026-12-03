import { CORE_VERSION } from './index';

test('core package is wired', () => {
  expect(CORE_VERSION).toBe('0.1.0');
});
