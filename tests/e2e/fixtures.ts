import { test as base } from "@playwright/test";

export * from "@playwright/test";

/**
 * Specs import `test` from here, not from "@playwright/test" (eslint enforces it).
 *
 * Every test is its own client: its requests carry an X-Forwarded-For address of their own. Without
 * one, Next fills in the socket's address, so every E2E request counted as one client (the loopback
 * address) and the tests of a shard shared the public limits between them. The slots limit (60 a minute) then ran out part-way
 * through a shard and a booking calendar stayed busy (aria-busy) until Playwright's retry.
 *
 * The addresses come from 198.18.0.0/15 (RFC 2544, set aside for testing), which no default
 * TRUSTED_PROXIES range covers, so the server reads them as the client. Contexts a test makes
 * itself with browser.newContext() get the same address: Playwright applies these options there too.
 * Don't set extraHTTPHeaders with test.use() or in the config: that replaces this fixture and the
 * address with it. Pass headers to the request or context instead.
 */
export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, provide, testInfo) => {
    await provide({ ...extraHTTPHeaders, "x-forwarded-for": testClientAddress(testInfo.workerIndex, nextTest++) });
  },
});

let nextTest = 0;

/**
 * A distinct address for each test of a worker process. workerIndex grows when Playwright replaces
 * a worker after a failure, so the replacement's counter starting at 0 doesn't reuse an address.
 */
export function testClientAddress(workerIndex: number, testNumber: number): string {
  const n = (workerIndex * 4096 + testNumber) % 131_072; // 2^17 addresses in 198.18.0.0/15
  return `198.${18 + (n >> 16)}.${(n >> 8) & 255}.${n & 255}`;
}
