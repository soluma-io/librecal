import { createVerify, type KeyObject } from "node:crypto";
import type { FetchLike } from "@/lib/integrations/types";

/**
 * In-memory fakes of Google Workspace with domain-wide delegation and of a Microsoft 365 tenant
 * with app-only access (INT-020): the token endpoints and the calendar endpoints the adapters call.
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Cal = { id: string; summary: string; accessRole: string; primary?: boolean };

/** Google: the JWT's signature is checked with the service account's public key; tokens are per person. */
export function createFakeWorkspace(publicKey: KeyObject, people: Record<string, Cal[]>) {
  const stats = { tokens: 0, calendarLists: 0, inserts: 0 };
  const authorizations: string[] = [];
  let delegationAuthorized = true;
  let down = false;

  const fetch: FetchLike = async (raw, init = {}) => {
    const url = new URL(raw);
    if (down) return json({ error: "backendError" }, 503);
    if (url.host === "oauth2.googleapis.com") {
      stats.tokens++;
      const form = new URLSearchParams(String(init.body));
      if (form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer") return json({ error: "unsupported_grant_type" }, 400);
      const [header, claims, signature] = form.get("assertion")!.split(".");
      const ok = createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, "base64url"));
      if (!ok) return json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, 400);
      if (!delegationAuthorized) return json({ error: "unauthorized_client", error_description: "Client is unauthorized to retrieve access tokens using this method." }, 401);
      const { sub } = JSON.parse(Buffer.from(claims, "base64url").toString()) as { sub: string };
      if (!people[sub]) return json({ error: "invalid_grant", error_description: "Invalid email or User ID" }, 400);
      return json({ access_token: `tok:${sub}`, expires_in: 3600, token_type: "Bearer" });
    }
    const auth = new Headers(init.headers).get("authorization") ?? "";
    authorizations.push(auth);
    const person = auth.replace(/^Bearer tok:/, "");
    if (!people[person]) return json({ error: "unauthorized" }, 401);
    const path = decodeURIComponent(url.pathname.replace("/calendar/v3", ""));
    if (path === "/users/me/calendarList") {
      stats.calendarLists++;
      return json({ items: people[person] });
    }
    if (/^\/calendars\/[^/]+\/events$/.test(path) && (init.method ?? "GET") === "GET") return json({ items: [] });
    if (/^\/calendars\/[^/]+\/events$/.test(path) && init.method === "POST") {
      stats.inserts++;
      return json({ id: `ev${stats.inserts}` });
    }
    return json({ error: "not found" }, 404);
  };

  return {
    fetch,
    stats,
    authorizations,
    revokeDelegation() {
      delegationAuthorized = false;
    },
    restoreDelegation() {
      delegationAuthorized = true;
    },
    goDown(value = true) {
      down = value;
    },
  };
}

/** Microsoft: the client credentials grant for one tenant, then Graph on /users/{email}. */
export function createFakeTenant(app: { tenantId: string; clientId: string; clientSecret: string }, mailboxes: Record<string, { id: string; name: string; isDefaultCalendar?: boolean }[]>) {
  const stats = { tokens: 0 };
  const paths: string[] = [];
  let consent = true;

  const fetch: FetchLike = async (raw, init = {}) => {
    const url = new URL(raw);
    if (url.host === "login.microsoftonline.com") {
      stats.tokens++;
      const form = new URLSearchParams(String(init.body));
      const ok =
        url.pathname === `/${app.tenantId}/oauth2/v2.0/token` &&
        form.get("grant_type") === "client_credentials" &&
        form.get("client_id") === app.clientId &&
        form.get("client_secret") === app.clientSecret &&
        form.get("scope") === "https://graph.microsoft.com/.default";
      return ok ? json({ access_token: "app-token", expires_in: 3600 }) : json({ error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." }, 401);
    }
    if (new Headers(init.headers).get("authorization") !== "Bearer app-token") return json({ error: { code: "InvalidAuthenticationToken" } }, 401);
    paths.push(`${init.method ?? "GET"} ${decodeURIComponent(url.pathname)}`);
    if (!consent) return json({ error: { code: "ErrorAccessDenied" } }, 403);
    const m = /^\/v1\.0\/users\/([^/]+)\/(.*)$/.exec(decodeURIComponent(url.pathname));
    if (!m) return json({ error: { code: "BadRequest" } }, 400);
    const [, user, rest] = m;
    if (!mailboxes[user]) return json({ error: { code: "ErrorInvalidUser" } }, 404);
    if (rest === "calendars") return json({ value: mailboxes[user].map((c) => ({ ...c, canEdit: true })) });
    if (rest.endsWith("/calendarView")) return json({ value: [] });
    return json({ error: { code: "NotFound" } }, 404);
  };

  return {
    fetch,
    stats,
    paths,
    withdrawConsent() {
      consent = false;
    },
  };
}
