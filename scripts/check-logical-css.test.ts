import { findPhysicalProperties } from './check-logical-css';

test('flags physical left/right properties and allows logical ones', () => {
  const css = `
    .a { margin-left: 4px; padding-inline-start: 2px; }
    .b { border-right: 1px solid; text-align: left; }
    .c { inset-inline-start: 0; left: 0; }
    .d { float: right; margin-inline: auto; }
    .e { border-top-left-radius: 2px; }`;
  expect(findPhysicalProperties(css).map((f) => f.property)).toEqual([
    'margin-left',
    'border-right',
    'text-align: left',
    'left',
    'float: right',
    'border-top-left-radius',
  ]);
});

test('ignores comments and the words in values like "inline-left-arrow"', () => {
  expect(findPhysicalProperties('/* margin-left: 0 */ .x { background: url(left.svg); }')).toEqual([]);
});
