# Smart API Retry for Activepieces

A TypeScript reliability demo for automation workflows that call an HTTP API. Transient failures and rate limits should not immediately break an otherwise healthy workflow.

Independent, AI-assisted portfolio project inspired by [Activepieces issue #6155](https://github.com/activepieces/activepieces/issues/6155). Not an official Activepieces piece or an upstream fix.

## What it does

- Retries HTTP 429, 500, 502, 503 and 504 and transient fetch failures.
- Uses capped exponential backoff with jitter and honors Retry-After seconds or HTTP-date.
- Limits attempts, cumulative waiting and per-attempt timeout; does not retry earlier than a server-requested delay when the delay exceeds budget.
- Returns HTTP status, success flag, attempts, accumulated wait and up to 64 KiB of response text.
- GET only, no automatic redirects or retries of write requests.

```mermaid
flowchart LR
    A[Trusted HTTPS API] --> B[HTTP GET]
    B --> C{Temporary failure?}
    C -->|No| D[Return status and body]
    C -->|Yes| E{Retry budget available?}
    E -->|Yes| F[Backoff and Retry-After]
    F --> B
    E -->|No| D
```

## Run the tested core

Requires Node.js 24. No dependencies needed for core tests.

```bash
git clone https://github.com/Talhasiddiqui2/activepieces-smart-api-retry.git
cd activepieces-smart-api-retry
npm test
```

Tests cover recovered server errors, rate limiting, permanent errors, network failures, retry bounds, response size limits and a real local HTTP server. GitHub Actions runs the same suite on pushes and pull requests.

## Try the Activepieces adapter

The adapter is source code for the Activepieces SDK workspace, not an independently installable npm package. The core is tested locally; the adapter has not been built or installed in a live Activepieces instance.

1. Set up the [Activepieces development environment](https://www.activepieces.com/docs/build-pieces/start-building).
2. From the Activepieces workspace, run `npm run cli pieces create` and scaffold a custom piece named `smart-api-retry`.
3. Copy the contents of `piece/src/` into the scaffold's src directory; retain the generated workspace configuration.
4. Follow the official custom piece build instructions and run `npm run build-piece smart-api-retry`. Check compatibility with your SDK release and test in your own instance.
5. Select **Resilient HTTP GET**, enter a trusted HTTPS API URL, and choose retry settings.

Example response after a temporary failure and recovery (illustrative):

```json
{"ok":true,"status":200,"attempts":2,"waitedMs":420,"body":"{\"status\":\"ready\"}","truncated":false}
```

For permanent HTTP failures the action returns `ok: false`; use a workflow branch to escalate. Exhausted network failures throw an error. Do not use with untrusted URLs: HTTPS alone does not prevent SSRF; enforce destination allowlists and network egress controls in production. Avoid sensitive responses in workflow logs. No credentials or client data included.

## Repository structure

- `piece/src/lib/retry.ts`: dependency-free retry engine.
- `piece/src/index.ts`: Activepieces SDK action adapter.
- `tests/retry.test.ts`: unit and integration tests.
- `.github/workflows/test.yml`: CI.

Portfolio: [talhasiddiqui.dev](https://talhasiddiqui.dev)
