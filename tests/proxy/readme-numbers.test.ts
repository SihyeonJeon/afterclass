import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PROXY_CACHE_SECONDS,
  PROXY_MAX_BODY_BYTES,
  PROXY_MAX_REDIRECTS,
  PROXY_MAX_UPSTREAM_IN_FLIGHT,
  PROXY_RATE_LIMIT,
  PROXY_RATE_WINDOW_MS,
} from '../../proxy/src/handler';
import { PROXY_MAX_RETRIES } from '../../core/src/backoff';

const readme = readFileSync(new URL('../../proxy/README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');

/** Req 58.4: the numbers the proxy README states are the numbers in the source. */
describe('proxy/README.md states the numbers of the source', () => {
  it('the limit per minute and the window', () => {
    expect(PROXY_RATE_WINDOW_MS).toBe(60_000);
    expect(readme).toContain(`more than ${PROXY_RATE_LIMIT} requests per minute from one client`);
    expect(readme).toContain(`at most ${PROXY_RATE_LIMIT} accepted requests per minute`);
  });
  it('the in-flight cap, the attempts, the redirects, the cache and the size', () => {
    expect(readme).toContain(`At most ${PROXY_MAX_UPSTREAM_IN_FLIGHT} requests to the`);
    expect(readme).toContain(`at most ${PROXY_MAX_RETRIES + 1} attempts upstream`);
    expect(readme).toContain(`at most ${PROXY_MAX_REDIRECTS} times`);
    expect(PROXY_CACHE_SECONDS).toBe(86_400);
    expect(readme).toContain('cached for a day');
    expect(readme).toContain(`capped at ${PROXY_MAX_BODY_BYTES / 1024 / 1024} MB`);
    expect(readme).toContain(`larger than ${PROXY_MAX_BODY_BYTES / 1024 / 1024} MB`);
  });
  it('what it keeps about visitors names the one header it reads and says the code stores nothing', () => {
    expect(readme).toContain('CF-Connecting-IP');
    expect(readme).toContain('No storage and no log in the code');
  });
  it('the source really holds no storage or log call', () => {
    for (const f of ['handler.ts', 'worker.ts']) {
      const code = readFileSync(new URL(`../../proxy/src/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/console\.|\bKV\b|\bD1\b|\bR2\b|Durable|cookie|writeFile|localStorage|sendBeacon/i);
    }
  });
});
