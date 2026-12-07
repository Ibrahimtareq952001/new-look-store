/** Calls to the Python AI service (services/ai). Every call carries the bearer token. */
import type { AiTranslation, Suggestion } from '@newlook/core/ai';

export type AiFailure = 'timeout' | 'bad_output' | 'unavailable';

export class AiError extends Error {
  constructor(readonly reason: AiFailure) {
    super(`ai service: ${reason}`);
    this.name = 'AiError';
  }
}

export type SuggestRequest = {
  images: Buffer[];
  types: { key: string; nameAr: string }[];
  occasions: string[];
};
export type TranslateRequest = {
  nameAr: string;
  descriptionAr: string | null;
  materialAr: string | null;
  colorNamesAr: string[];
};

export type AiClient = {
  cutout(img: Buffer): Promise<Buffer>;
  /** `budgetS` is what is left of the job's time: sent as `deadline_s`, and our own fetch aborts at it. */
  suggest(req: SuggestRequest, budgetS: number): Promise<Suggestion>;
  translate(req: TranslateRequest, budgetS: number): Promise<AiTranslation>;
};

/** 502 is the model's bad answer, 504 its timeout; everything else (401, 503, other 5xx) is "unavailable". */
function reasonOf(status: number): AiFailure {
  if (status === 502) return 'bad_output';
  if (status === 504) return 'timeout';
  return 'unavailable';
}

export function createAiClient(opts: { baseUrl: string; token: string; timeoutMs: number }): AiClient {
  const base = opts.baseUrl.replace(/\/+$/, '');

  async function call(
    path: string,
    init: { body: string | Uint8Array; contentType: string },
    timeoutMs: number,
    onAbort: AiFailure,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.token}`, 'Content-Type': init.contentType },
        body: init.body,
        // Timeouts: /cutout uses AI_TIMEOUT_MS (default 120 s, at most MAX_AI_TIMEOUT_MS); /suggest and
        // /translate use what is left of the job's running limit, counted from the worker's start of it
        // (decision 2026-12-07), the same number the service gets as deadline_s.
        signal: AbortSignal.timeout(Math.max(1, Math.ceil(timeoutMs))),
      });
    } catch (e) {
      throw new AiError(e instanceof Error && e.name === 'TimeoutError' ? onAbort : 'unavailable');
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new AiError(reasonOf(res.status));
    }
    return res;
  }

  async function json(
    path: string,
    body: Record<string, unknown>,
    budgetS: number,
  ): Promise<Record<string, unknown>> {
    const res = await call(
      path,
      { body: JSON.stringify({ ...body, deadline_s: budgetS }), contentType: 'application/json' },
      Math.max(1, budgetS * 1000),
      'timeout', // an abort by budget is a timeout
    );
    try {
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
    } catch {
      // falls through
    }
    throw new AiError('bad_output');
  }

  return {
    async cutout(img) {
      // Our own abort of a cutout is "unavailable": the service did not answer in time.
      const res = await call(
        '/cutout',
        { body: new Uint8Array(img), contentType: 'application/octet-stream' },
        opts.timeoutMs,
        'unavailable',
      );
      return Buffer.from(await res.arrayBuffer());
    },
    async suggest(req, budgetS) {
      const data = await json(
        '/suggest',
        {
          images: req.images.map((i) => i.toString('base64')),
          types: req.types,
          occasions: req.occasions,
        },
        budgetS,
      );
      const s = data.suggestion;
      if (!s || typeof s !== 'object') throw new AiError('bad_output');
      return s as Suggestion;
    },
    async translate(req, budgetS) {
      const data = await json('/translate', req, budgetS);
      if (!Array.isArray(data.colorNamesEn)) throw new AiError('bad_output');
      return data as unknown as AiTranslation;
    },
  };
}
