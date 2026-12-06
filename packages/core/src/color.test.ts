import { COLOR_CHANGE_LIMIT, SOFT_MASK_LIMIT, deltaE2000, rgbToLab } from './color';

describe('deltaE2000 (Sharma, Wu and Dalal 2005 test data)', () => {
  const cases: [number, [number, number, number], [number, number, number], number][] = [
    [1, [50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [7, [50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [17, [50, 2.5, 0], [73, 25, -18], 27.1492],
    [25, [60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ];
  it.each(cases)('pair %i', (_n, a, b, want) => {
    expect(deltaE2000({ l: a[0], a: a[1], b: a[2] }, { l: b[0], a: b[1], b: b[2] })).toBeCloseTo(want, 4);
  });

  it('is 0 for the same colour', () => {
    const x = { l: 42, a: 10, b: -20 };
    expect(deltaE2000(x, x)).toBe(0);
  });
});

describe('rgbToLab', () => {
  it('white is (100, 0, 0)', () => {
    const w = rgbToLab(255, 255, 255);
    expect(w.l).toBeCloseTo(100, 1);
    expect(w.a).toBeCloseTo(0, 1);
    expect(w.b).toBeCloseTo(0, 1);
  });
  it('black is (0, 0, 0)', () => {
    expect(rgbToLab(0, 0, 0).l).toBeCloseTo(0, 3);
  });
});

it('the colour change limit is a positive number', () => {
  expect(COLOR_CHANGE_LIMIT).toBeGreaterThan(0);
});

it('the soft mask limit is a share between 0 and 1', () => {
  expect(SOFT_MASK_LIMIT).toBeGreaterThan(0);
  expect(SOFT_MASK_LIMIT).toBeLessThan(1);
});
