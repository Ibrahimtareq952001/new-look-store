import { createWarmer, sitePagesFor, siteWavesFor, warmInWaves } from './warm';

test('a product change warms its page in both languages, the home pages and every collection', () => {
  const pages = sitePagesFor('NL-0001');
  expect(pages).toEqual(
    expect.arrayContaining(['/p/NL-0001', '/en/p/NL-0001', '/', '/en', '/collection', '/en/collection']),
  );
  for (const slug of ['weddings', 'work', 'casual', 'winter']) {
    expect(pages).toContain(`/collection/${slug}`);
    expect(pages).toContain(`/en/collection/${slug}`);
  }
  expect(new Set(pages).size).toBe(pages.length);
  expect(sitePagesFor()).not.toContain('/p/NL-0001'); // a settings change: no product page
});

/** A visit that waits until the test lets it finish. */
function slowVisits() {
  const visited: string[] = [];
  const waiting: (() => void)[] = [];
  const visit = (path: string) =>
    new Promise<void>((resolve) => {
      visited.push(path);
      waiting.push(resolve);
    });
  const finishAll = async () => {
    while (waiting.length) waiting.shift()!();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { visit, visited, finishAll };
}

test('a burst of saves warms each page at most twice: the run going on, then one more with everything new', async () => {
  const v = slowVisits();
  const warm = createWarmer(v.visit);
  const first = warm(['/p/NL-0001', '/']);
  const second = warm(['/p/NL-0002', '/']);
  const third = warm(['/p/NL-0003']);
  await new Promise((r) => setTimeout(r, 0));
  expect(v.visited).toEqual(['/p/NL-0001', '/']); // the next run waits for this one
  await v.finishAll();
  await first;
  expect(v.visited.slice(2).sort()).toEqual(['/', '/p/NL-0002', '/p/NL-0003']);
  await v.finishAll();
  await Promise.all([second, third]);
  expect(v.visited).toHaveLength(5);
});

test('a page that fails to warm never fails the save, and the others are still warmed', async () => {
  const visited: string[] = [];
  const errors: unknown[] = [];
  const warm = createWarmer(
    async (path) => {
      visited.push(path);
      if (path === '/') throw new Error('connection refused');
    },
    (e) => errors.push(e),
  );
  await expect(warm(['/', '/en'])).resolves.toBeUndefined();
  expect(visited.sort()).toEqual(['/', '/en']);
  expect(errors).toHaveLength(1);
});

test('the product page is warmed first, alone, then the lists (fourteen renders at once made it 2 s)', async () => {
  expect(siteWavesFor('NL-0001')).toEqual([['/p/NL-0001', '/en/p/NL-0001'], sitePagesFor()]);
  expect(siteWavesFor()).toEqual([sitePagesFor()]); // a settings change: lists only

  const v = slowVisits();
  const done = warmInWaves(createWarmer(v.visit), siteWavesFor('NL-0001'));
  await new Promise((r) => setTimeout(r, 0));
  expect(v.visited).toEqual(['/p/NL-0001', '/en/p/NL-0001']); // the lists wait
  await v.finishAll();
  expect(v.visited).toHaveLength(2 + sitePagesFor().length);
  await v.finishAll();
  await expect(done).resolves.toBeUndefined();
});
