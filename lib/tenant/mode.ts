/**
 * Set by `proxy.ts` on every request it lets through, from the request's host (ADR-0023). A copy
 * sent by the client is always replaced or removed there, so the value is the server's own.
 */
export const ORGANIZATION_HEADER = "x-meetpad-organization";

/**
 * Whether this server serves several organizations, each on its own host (`MULTI_TENANT=true`).
 * Read straight from the environment, so it works in `proxy.ts`, before `getEnv()` runs and in
 * tests; lib/env.ts validates the value at startup.
 */
export function isMultiTenant(): boolean {
  const value = process.env.MULTI_TENANT?.trim().toLowerCase();
  return value === "true" || value === "1";
}
