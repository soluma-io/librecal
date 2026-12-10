import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Links point at the organization's own host (ADR-0023): `organizationAppUrl()` in
 * lib/tenant/origin.ts, which is APP_URL on a server with one organization. APP_URL itself is the
 * server's address. A file that reads it outside the list below fails this test: build the link
 * from `organizationAppUrl()` instead, or add the file here with its reason.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCANNED = /^(app|features|jobs|lib)\//;
const SKIPPED = /\.test\.tsx?$/;
const APP_URL = /\bAPP_URL\b/;

const ALLOWED: { path: string; why: string }[] = [
  { path: "lib/env.ts", why: "defines and validates it" },
  { path: "lib/tenant/origin.ts", why: "the organization's origin falls back to it" },
  { path: "lib/tenant/ical-uid.ts", why: "the iCalendar UID domain is the server's, not a link" },
  { path: "jobs/register.ts", why: "hands its deps' APP_URL to organizationAppUrl(), which falls back to it" },
  { path: "features/calendars/server/deps.ts", why: "hands its deps' APP_URL to organizationAppUrl(), which falls back to it" },
  { path: "lib/auth/server.ts", why: "sets each organization's Better Auth APP_URL to its primary origin" },
  { path: "lib/auth/auth.ts", why: "its env.APP_URL is the organization's origin, set by lib/auth/server.ts" },
  { path: "lib/auth/oidc.ts", why: "documents the OIDC redirect URI registered at the provider (per organization in a later stage)" },
  { path: "app/api/integrations/[provider]/connect/route.ts", why: "OAuth redirect URIs are registered with Google, Microsoft and Zoom for APP_URL (shared callback in a later stage)" },
  { path: "app/api/integrations/[provider]/callback/route.ts", why: "OAuth redirect URIs are registered with Google, Microsoft and Zoom for APP_URL (shared callback in a later stage)" },
  { path: "app/api/sms/inbound/[provider]/route.ts", why: "the SMS inbound webhook is server-wide" },
  { path: "features/platform/server/organizations.ts", why: "only the scheme and port, for the new organization's own host (originForHost), before any request runs as it" },
  { path: "features/sso/server/actions.ts", why: "SAML ACS and metadata URLs stay on APP_URL until SSO moves per organization" },
  { path: "app/(dashboard)/settings/(organization)/access/page.tsx", why: "SAML ACS and metadata URLs stay on APP_URL until SSO moves per organization" },
];

function readers(): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out
    .split("\0")
    .filter((path) => SCANNED.test(path) && !SKIPPED.test(path) && /\.(ts|tsx)$/.test(path))
    .filter((path) => {
      try {
        return APP_URL.test(readFileSync(join(ROOT, path), "utf8"));
      } catch {
        return false; // deleted in the working tree
      }
    });
}

describe("APP_URL", () => {
  const found = readers();

  it("is read only where a link must not follow the organization's host", () => {
    const unexplained = found.filter((path) => !ALLOWED.some((a) => a.path === path));
    expect(unexplained, "Build links from organizationAppUrl() (lib/tenant/origin.ts), or add the file to ALLOWED with its reason").toEqual([]);
  });

  it("has no allowlist entry for a file that no longer reads it", () => {
    expect(ALLOWED.filter((a) => !found.includes(a.path)).map((a) => a.path)).toEqual([]);
  });
});
