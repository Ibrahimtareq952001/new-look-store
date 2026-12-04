import { demoSilhouette, refuseWhenPublic } from './seed-demo';

test('demo data never goes to a public site', () => {
  expect(() => refuseWhenPublic({ SITE_PUBLIC: 'true' })).toThrow(/local development only/);
  expect(() => refuseWhenPublic({ SITE_PUBLIC: 'false' })).not.toThrow();
  expect(() => refuseWhenPublic({})).not.toThrow();
});

test('the demo photo is a silhouette in the colour itself', () => {
  const svg = demoSilhouette('#1F2A44');
  expect(svg).toContain('fill="#1F2A44"');
  expect(svg.startsWith('<svg')).toBe(true);
});
