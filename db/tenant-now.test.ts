import { afterEach, describe, expect, it, vi } from "vitest";

// Next's server installs AsyncLocalStorage on globalThis before its stores are made; so does this test.
vi.hoisted(async () => {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
});
const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
const { currentOrganizationNow, ORGANIZATION_HEADER, runAsTenant } = await import("./tenant");

/**
 * `currentOrganizationNow` reads the request's organization from Next's request store, which is not
 * public API: this proves the store and its shape after every Next upgrade.
 */
describe("currentOrganizationNow (ADR-0023)", () => {
  afterEach(() => vi.unstubAllEnvs());
  const inRequest = <T>(headers: Record<string, string>, fn: () => T): T =>
    workUnitAsyncStorage.run({ type: "request", headers: new Headers(headers) } as never, fn);

  it("is `default` on a server with one organization, whatever the request says", () => {
    vi.stubEnv("MULTI_TENANT", "false");
    expect(inRequest({ [ORGANIZATION_HEADER]: "acme" }, currentOrganizationNow)).toBe("default");
    expect(currentOrganizationNow()).toBe("default");
  });

  it("reads the request's organization on a server with several", () => {
    vi.stubEnv("MULTI_TENANT", "true");
    expect(inRequest({ [ORGANIZATION_HEADER]: "acme" }, currentOrganizationNow)).toBe("acme");
    expect(inRequest({}, currentOrganizationNow)).toBeUndefined();
    expect(currentOrganizationNow()).toBeUndefined();
  });

  it("prefers runAsTenant's organization", async () => {
    vi.stubEnv("MULTI_TENANT", "true");
    expect(await inRequest({ [ORGANIZATION_HEADER]: "acme" }, () => runAsTenant("beta", currentOrganizationNow))).toBe("beta");
  });
});
