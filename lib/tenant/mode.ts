/**
 * Set by `proxy.ts` on every request it lets through, from the request's host (ADR-0023). A copy
 * sent by the client is always replaced or removed there, so the value is the server's own.
 */
export const ORGANIZATION_HEADER = "x-meetpad-organization";

/**
 * Set by `proxy.ts` (and a client's copy always removed) when it shows a suspended or cancelled
 * organization's notice in place of the page asked for (ADR-0023, Stage 5). The notice page
 * answers only with it, so the page is never reached directly.
 */
export const UNAVAILABLE_HEADER = "x-meetpad-unavailable";

/**
 * Where that notice lives. The underscore keeps it from ever being a username's booking page
 * (usernames are letters, digits and dashes).
 */
export const UNAVAILABLE_PATH = "/organization_unavailable";

/**
 * Whether this server serves several organizations, each on its own host (`MULTI_TENANT=true`).
 * Read straight from the environment, so it works in `proxy.ts`, before `getEnv()` runs and in
 * tests; lib/env.ts validates the value at startup.
 */
export function isMultiTenant(): boolean {
  const value = process.env.MULTI_TENANT?.trim().toLowerCase();
  return value === "true" || value === "1";
}
