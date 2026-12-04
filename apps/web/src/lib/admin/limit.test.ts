import { createLimit, imageConcurrency } from './limit';

/** A task that runs until the test lets it finish. */
function gate() {
  let open!: () => void;
  let fail!: (e: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { done, open, fail };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('8 jobs at once: 2 run, 6 wait their turn, in order, and all finish', async () => {
  const limit = createLimit(2);
  const gates = Array.from({ length: 8 }, gate);
  const started: number[] = [];
  const results = gates.map((g, i) =>
    limit.run(async () => {
      started.push(i);
      await g.done;
      return i;
    }),
  );
  await tick();
  expect([limit.active, limit.waiting, started]).toEqual([2, 6, [0, 1]]);
  gates[1]!.open();
  await tick();
  expect([limit.active, limit.waiting, started]).toEqual([2, 5, [0, 1, 2]]);
  gates.forEach((g) => g.open());
  expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  expect([limit.active, limit.waiting, limit.peak]).toEqual([0, 0, 2]);
});

test('a job that fails frees its place for the next one', async () => {
  const limit = createLimit(1);
  const a = gate();
  const first = limit.run(() => a.done);
  const second = limit.run(async () => 'ran');
  a.fail(new Error('broken photo'));
  await expect(first).rejects.toThrow('broken photo');
  expect(await second).toBe('ran');
  expect(limit.active).toBe(0);
});

test('IMAGE_CONCURRENCY: 2 when unset; a whole number from 1 to 16; anything else stops the server', () => {
  expect(imageConcurrency({})).toBe(2);
  expect(imageConcurrency({ IMAGE_CONCURRENCY: '' })).toBe(2);
  expect(imageConcurrency({ IMAGE_CONCURRENCY: '3' })).toBe(3);
  for (const bad of ['0', '-1', '1.5', 'two', '17']) {
    expect(() => imageConcurrency({ IMAGE_CONCURRENCY: bad }), bad).toThrow(/IMAGE_CONCURRENCY/);
  }
});
