import { createAction, createPiece, PieceAuth, Property } from '@activepieces/pieces-framework';
import { retryRequest, readLimitedBody } from './lib/retry';

const resilientGet = createAction({
  name: 'resilient_get',
  displayName: 'Resilient HTTP GET',
  description: 'Fetch a trusted HTTPS endpoint with bounded retries for temporary failures.',
  auth: PieceAuth.None(),
  props: {
    url: Property.ShortText({displayName: 'HTTPS URL', required: true}),
    attempts: Property.Number({displayName: 'Maximum attempts (1–5)', required: true, defaultValue: 3}),
    baseDelay: Property.Number({displayName: 'Base delay (ms)', required: true, defaultValue: 500}),
    maxDelay: Property.Number({displayName: 'Maximum delay (ms)', required: true, defaultValue: 10000}),
  },
  async run(context) {
    const url = new URL(context.propsValue.url);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new Error('Use a trusted HTTPS URL without embedded credentials');
    const result = await retryRequest(
      signal => fetch(url, {method:'GET', redirect:'manual', signal}),
      {
        attempts: context.propsValue.attempts,
        baseDelayMs: context.propsValue.baseDelay,
        maxDelayMs: context.propsValue.maxDelay,
        timeoutMs: 5000,
        maxWaitMs: 20000,
      },
    );
    const output = await readLimitedBody(result.response);
    return {
      ok: result.response.ok,
      status: result.response.status,
      attempts: result.attempts,
      waitedMs: result.waitedMs,
      ...output,
    };
  },
});

export const smartApiRetry = createPiece({
  displayName: 'Smart API Retry',
  auth: PieceAuth.None(),
  logoUrl: 'https://raw.githubusercontent.com/Talhasiddiqui2/activepieces-smart-api-retry/main/assets/logo.svg',
  authors: ['Talhasiddiqui2'],
  actions: [resilientGet],
  triggers: [],
});
