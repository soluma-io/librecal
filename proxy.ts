import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { REQUEST_PATH_HEADER } from "@/features/account/two-factor-policy";
import { REQUEST_METHOD_HEADER } from "@/lib/auth/impersonation-policy";
import { isProtectedPath, isSignInHostPath } from "@/lib/auth/protected-paths";
import { LANG_HEADER, LANG_PARAM } from "@/lib/i18n/config";
import { matchLocale } from "@/lib/i18n/resolve";
import { buildCsp, createNonce, frameAncestorsFor, usesEmbedAllowList } from "@/lib/security/csp";
import { domainDirectory, normalizeHost, originForHost } from "@/lib/tenant/domains";
import { embedAllowedOrigins } from "@/lib/tenant/embed-origins";
import { isMultiTenant, ORGANIZATION_HEADER, UNAVAILABLE_HEADER, UNAVAILABLE_PATH } from "@/lib/tenant/mode";

/**
 * Next.js 16 Proxy (formerly middleware). Runs on the Node.js runtime.
 * 1. Per-request CSP nonce (NFR-006). frame-ancestors is 'none' except for public booking pages
 *    requested with ?embed=1, which get the organization's embed allow-list (EMB-005), else
 *    EMBED_ALLOWED_ORIGINS from process.env (validated at startup by lib/env.ts; invalid fails
 *    closed). Only those requests read the list (lib/tenant/embed-origins.ts, cached briefly).
 * 2. Server Action POSTs without Origin/Sec-Fetch-Site are refused (CSRF backstop).
 * 3. Optimistic auth redirect for dashboard routes: only checks that a session cookie exists;
 *    every page and action still validates the session server-side (requireUser).
 * 0. Before all of that, the organization (ADR-0023): on a server with several organizations
 *    (MULTI_TENANT) the request's host names it, and an unknown host gets a 404. The organization
 *    travels to the app in ORGANIZATION_HEADER, which db/tenant.ts reads for every query; a copy
 *    sent by the client is always dropped. It runs for every path but static build files, so no
 *    request reaches a page, action or route handler without it. An organization that is not
 *    active (suspended or cancelled by the platform) gets 403 on its API and actions and a notice
 *    in place of every page. A verified custom domain (Stage 7) serves its organization's booking
 *    pages; its sign-in and app pages redirect to the organization's sign-in host.
 */

/**
 * Server-wide endpoints that answer on any host and belong to no organization: the platform's
 * probes and metrics, and inbound SMS (a STOP covers the server's sender number, `sms_opt_out`).
 * The Stripe webhook per organization answers on any host too: its path names the organization,
 * and the handler runs as that one (the old path without it is `default`'s and keeps its host).
 */
const SERVER_WIDE_PATHS = /^\/api\/(health(\/|$)|metrics$|sms\/inbound\/|payments\/stripe\/webhook\/[^/]+$)/;

/**
 * The calendar providers' OAuth callback answers on any host too: the providers know one redirect
 * URI, on APP_URL, whose host may be no organization's. The handler finds the organization in the
 * OAuth state and sends the browser on to that organization's host, where it runs as it.
 */
const ANY_HOST_PATHS = /^\/api\/integrations\/[^/]+\/callback$/;

/** The one organization of a server without MULTI_TENANT (db/schema/organization.ts). */
const DEFAULT_ORGANIZATION = "default";

/**
 * The platform API (ADR-0023, Stage 5) belongs to no organization and answers only on a host that
 * serves none (the server's own name inside the hosting network, say): on an organization's host it
 * does not exist.
 */
const PLATFORM_PATHS = /^\/api\/platform(\/|$)/;

type RequestOrganization = { organizationId: string | null; custom: boolean };

/** The organization for this request, null for an unknown host (or the platform API on a known one), "" when none applies. */
async function organizationFor(request: NextRequest): Promise<RequestOrganization> {
  const { pathname } = request.nextUrl;
  const none = { organizationId: "", custom: false };
  if (!isMultiTenant() || SERVER_WIDE_PATHS.test(pathname)) return none;
  const host = normalizeHost(request.headers.get("host"));
  if (PLATFORM_PATHS.test(pathname)) return host && (await domainDirectory().organizationFor(host)) ? { organizationId: null, custom: false } : none;
  const entry = host ? await domainDirectory().hostEntry(host) : null;
  if (entry === null) return ANY_HOST_PATHS.test(pathname) ? none : { organizationId: null, custom: false };
  return entry;
}

/** The same address on the organization's sign-in host (its subdomain), for a page asked for on a custom domain. */
async function onSignInHost(request: NextRequest, organizationId: string): Promise<URL | null> {
  const appUrl = process.env.APP_URL;
  if (!appUrl) return null;
  const { signIn } = await domainDirectory().hostsFor(organizationId);
  // No sign-in host apart from this one (an organization with only custom domains): stay.
  if (!signIn || signIn === normalizeHost(request.headers.get("host") ?? "")) return null;
  const { pathname, search } = request.nextUrl;
  return new URL(`${pathname}${search}`, originForHost(signIn, appUrl));
}

function isPrefetch(request: NextRequest): boolean {
  return request.headers.has("next-router-prefetch") || request.headers.get("purpose") === "prefetch";
}

export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;

  const { organizationId, custom } = await organizationFor(request);
  if (organizationId === null) {
    return new NextResponse("There is nothing at this address.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(ORGANIZATION_HEADER);
  requestHeaders.delete(UNAVAILABLE_HEADER);
  if (organizationId) requestHeaders.set(ORGANIZATION_HEADER, organizationId);
  // A suspended or cancelled organization (ADR-0023, Stage 5) serves nobody: its API answers 403,
  // its pages show that it is not available, and nobody signs in. Its data is kept. Only asked on a
  // server with several organizations (`organizationId` is "" otherwise), cached briefly.
  const unavailable = organizationId !== "" && !(await domainDirectory().isServing(organizationId));
  const isApi = pathname.startsWith("/api/") || pathname === "/api";
  if (unavailable && (isApi || (request.method === "POST" && request.headers.has("next-action")))) {
    return NextResponse.json(
      { error: "This organization is not available.", code: "ORGANIZATION_SUSPENDED" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  // A custom domain serves booking pages; sign-in and the app are on the organization's sign-in host.
  if (custom && organizationId && !unavailable && !isApi && isSignInHostPath(pathname)) {
    const target = await onSignInHost(request, organizationId);
    if (target) return NextResponse.redirect(target, 307);
  }
  // API routes and prefetches only need the organization (they never got the page headers below).
  if (!unavailable && (isApi || isPrefetch(request))) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (!unavailable && isProtectedPath(pathname) && !getSessionCookie(request)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }

  // CSRF backstop: Next.js rejects a Server Action whose Origin doesn't match the host, but lets
  // one without any Origin through. Browsers always send Origin (or Sec-Fetch-Site) on POST, so
  // a state-changing action request carrying neither is refused.
  if (request.method === "POST" && request.headers.has("next-action") && !request.headers.has("origin") && request.headers.get("sec-fetch-site") !== "same-origin") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const nonce = createNonce();
  // On a server with one organization, that is `default`.
  const allowedOrigins = usesEmbedAllowList(pathname, searchParams) ? await embedAllowedOrigins(organizationId || DEFAULT_ORGANIZATION) : undefined;
  const csp = buildCsp(nonce, {
    dev: process.env.NODE_ENV === "development",
    frameAncestors: frameAncestorsFor(pathname, searchParams, allowedOrigins),
  });
  requestHeaders.set("x-nonce", nonce);
  // ?lang forces the language (I18N-003). A client-sent copy of the header is never trusted.
  requestHeaders.delete(LANG_HEADER);
  const lang = matchLocale(searchParams.get(LANG_PARAM));
  if (lang) requestHeaders.set(LANG_HEADER, lang);
  // NFR-010: a correlation id per request (a valid one from the reverse proxy is kept).
  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && /^[A-Za-z0-9._-]{8,128}$/.test(incoming) ? incoming : crypto.randomUUID();
  requestHeaders.set("x-request-id", requestId);
  // Lets the root layout drop page chrome (the source footer) inside the compact embed view.
  requestHeaders.set("x-meetpad-embed", searchParams.get("embed") === "1" ? "1" : "0");
  requestHeaders.set("Content-Security-Policy", csp);
  // The page being opened, so the two-factor requirement can send the member back to it after setup.
  requestHeaders.set(REQUEST_PATH_HEADER, `${pathname}${search}`);
  // Whether a form body is a posted Server Action or an action's redirect being rendered (ADM-016).
  requestHeaders.set(REQUEST_METHOD_HEADER, request.method);

  // Any page of an unavailable organization shows the notice in its place (the address stays).
  if (unavailable) requestHeaders.set(UNAVAILABLE_HEADER, "1");
  const response = unavailable
    ? NextResponse.rewrite(new URL(UNAVAILABLE_PATH, request.url), { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } });
  if (unavailable) response.headers.set("X-Robots-Tag", "noindex");
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Request-Id", requestId);
  // HSTS only for an https deployment (APP_URL is runtime config; next.config headers are not).
  if (process.env.APP_URL?.startsWith("https://")) response.headers.set("Strict-Transport-Security", "max-age=63072000");
  return response;
}

export const config = {
  // Everything but the build's static files: each request needs its organization (above).
  matcher: ["/((?!_next/static|_next/image).*)"],
};
