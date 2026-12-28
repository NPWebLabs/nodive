export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter = 0) { super(message); }
}
/** The service could not be reached at all. The task waits and tries again. */
export class OfflineError extends Error { constructor(readonly host: string) { super(`Could not reach ${host}. Check the internet connection and the address in Settings.`); } }
/** Worth waiting for: no connection, a dropped connection, or a busy service. An empty account or a bad key is not. */
export function isPassing(e: unknown, local = false): boolean {
  if (e instanceof OfflineError) return local || !/^(localhost|127\.|\[::1\])/.test(e.host);
  if (e instanceof ApiError) return (e.status === 429 || e.status >= 500) && !/quota|billing|credit|balance/i.test(e.message);
  return e instanceof Error && (/^(terminated|fetch failed|network error)$/i.test(e.message) || /ECONNRESET|ETIMEDOUT|socket hang up|stopped responding/i.test(`${e.message} ${(e as any).cause?.code ?? ''}`));
}
const RETRYABLE = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);
const IDLE_MS = 120_000;

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(t); reject(signal!.reason); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

export async function readError(res: Response): Promise<ApiError> {
  const body = await res.text().catch(() => '');
  let msg = body.slice(0, 400);
  try { const j = JSON.parse(body); const e = (Array.isArray(j) ? j[0] : j).error; msg = e?.message ?? (typeof e === 'string' ? e : msg); } catch { /* not JSON */ }
  return new ApiError(msg || `HTTP ${res.status}`, res.status, Number(res.headers.get('retry-after')) || 0);
}

/** POST and yield each SSE `data:` payload as JSON. Retries only until the first event arrives. */
export async function* postStream(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal, tries = 4): AsyncGenerator<any> {
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
      if (res.ok) break;
      const err = await readError(res);
      if (!RETRYABLE.has(err.status) || attempt >= tries - 1) throw err;
      await sleep(Math.min(err.retryAfter * 1000 || 600 * 2 ** attempt, 20_000), signal);
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      if (e instanceof ApiError || attempt >= tries - 1) throw e instanceof ApiError ? e : new OfflineError(new URL(url).host);
      await sleep(600 * 2 ** attempt, signal);
    }
  }
  yield* parseSse(res.body!, signal);
}

export async function* parseSse(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<any> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      let timer!: NodeJS.Timeout;
      const idle = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('The model stopped responding.')), IDLE_MS); });
      const { done, value } = await Promise.race([reader.read(), idle]).finally(() => clearTimeout(timer));
      if (signal?.aborted) throw signal.reason;
      buf += done ? '\n' : decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data && data !== '[DONE]') yield JSON.parse(data);
      }
      if (done) return;
    }
  } finally { reader.cancel().catch(() => {}); }
}

/** Give up when the model goes silent. */
export async function* withIdleLimit<T>(source: AsyncIterable<T>): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]();
  try {
    for (;;) {
      let timer!: NodeJS.Timeout;
      const r = await Promise.race([it.next(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('The model stopped responding.')), IDLE_MS); })]).finally(() => clearTimeout(timer));
      if (r.done) return;
      yield r.value;
    }
  } finally { void it.return?.(); }
}

export function parseArgs(json: string): Record<string, any> {
  try { const v = JSON.parse(json || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : { _invalid: json }; } catch { return { _invalid: json }; }
}

export async function getModels(url: string, headers: Record<string, string>): Promise<string[]> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw await readError(res);
  const j: any = await res.json();
  return (j.data ?? j.models ?? []).map((m: any) => String(m.id ?? m.name).replace(/^models\//, '')).filter(Boolean);
}
