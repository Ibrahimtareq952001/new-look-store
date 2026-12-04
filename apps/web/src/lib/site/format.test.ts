import { expect, it } from 'vitest';
import { comma, joinList } from './format';

it('lists with the Arabic comma in Arabic and a Latin comma in English', () => {
  expect(joinList(['M', 'L'], 'ar')).toBe('M، L');
  expect(joinList(['M', 'L'], 'en')).toBe('M, L');
  expect(`Navy blazer${comma('en')}Navy`).toBe('Navy blazer, Navy');
});
