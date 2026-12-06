export type HealthResult = { ok: boolean; checks: Record<string, 'ok' | 'down'> };

/** Runs every check in parallel. A rejection or a timeout is `down`; the error is never kept. */
export async function runChecks(
  checks: Record<string, () => Promise<unknown>>,
  timeoutMs = 2_000,
): Promise<HealthResult> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]): Promise<[string, 'ok' | 'down']> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
        });
        await Promise.race([check(), timeout]);
        return [name, 'ok'];
      } catch {
        return [name, 'down'];
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  const result = Object.fromEntries(entries);
  return { ok: entries.every(([, s]) => s === 'ok'), checks: result };
}
