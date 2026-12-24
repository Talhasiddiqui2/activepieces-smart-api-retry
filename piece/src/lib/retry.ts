export interface RetryOptions {
  attempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  timeoutMs: number;
  maxWaitMs: number;
}
export interface Hooks {
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  now: () => number;
}
const defaults: Hooks = {
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  random: Math.random,
  now: Date.now,
};
const retryable = new Set([429, 500, 502, 503, 504]);

export function retryAfterMs(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function validate(o: RetryOptions) {
  const ranges = [[o.attempts,1,5],[o.baseDelayMs,100,5000],
    [o.maxDelayMs,o.baseDelayMs,15000],[o.timeoutMs,100,10000],[o.maxWaitMs,0,30000]];
  if (ranges.some(([v,min,max]) => !Number.isInteger(v) || v < min || v > max))
    throw new RangeError('Retry settings outside allowed limits');
}

export async function retryRequest(
  request: (signal: AbortSignal) => Promise<Response>,
  options: RetryOptions,
  hooks: Hooks = defaults,
): Promise<{response: Response; attempts: number; waitedMs: number}> {
  validate(options);
  let waitedMs = 0;
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    let response: Response | undefined;
    let error: unknown;
    try {
      response = await request(AbortSignal.timeout(options.timeoutMs));
    } catch (cause) {
      error = cause;
      if (!(cause instanceof TypeError || (cause instanceof Error &&
        ['AbortError','TimeoutError'].includes(cause.name)))) throw cause;
    }
    if (response && (!retryable.has(response.status) || attempt === options.attempts))
      return {response, attempts: attempt, waitedMs};
    if (!response && attempt === options.attempts) throw new Error('HTTP request failed after retry attempts', {cause: error});
    const ceiling = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1));
    const backoff = Math.round(ceiling * (0.5 + 0.5 * hooks.random()));
    const serverDelay = response ? retryAfterMs(response.headers.get('retry-after'), hooks.now()) : undefined;
    const delay = Math.max(backoff, serverDelay ?? 0);
    if (delay > options.maxDelayMs || waitedMs + delay > options.maxWaitMs) {
      if (response) return {response, attempts: attempt, waitedMs};
      throw new Error('Retry delay budget exhausted', {cause: error});
    }
    if (response?.body) await response.body.cancel();
    await hooks.sleep(delay);
    waitedMs += delay;
  }
  throw new Error('Unexpected retry state');
}

export async function readLimitedBody(response: Response, maxBytes = 65536): Promise<{body: string; truncated: boolean}> {
  if (!response.body) return {body: '', truncated: false};
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let remaining = maxBytes;
  let body = '';
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) return {body: body + decoder.decode(), truncated: false};
      if (value.byteLength > remaining) {
        body += decoder.decode(value.subarray(0, remaining), {stream:true});
        await reader.cancel();
        return {body: body + decoder.decode(), truncated: true};
      }
      body += decoder.decode(value, {stream:true});
      remaining -= value.byteLength;
    }
  } finally { reader.releaseLock(); }
}
