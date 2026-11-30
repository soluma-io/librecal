import type { FetchLike } from "@/lib/integrations/types";

/**
 * An in-memory CalDAV server, used through the injectable fetch: just what tsdav asks for when it
 * discovers an account, lists calendars and reads, writes and deletes events. Every request must
 * carry an `Authorization` header that `authorize` accepts, else it gets 401, so tests can check
 * which credentials (Basic or Bearer) reach the server. Layout under `origin`:
 * `/.well-known/caldav` → `/dav/cal/` (root) → principal `/dav/principal/{user}/` → home
 * `/dav/cal/{user}/` → one collection per calendar.
 */

export type FakeCalendar = { slug: string; name: string; color?: string };

const XML = { "content-type": "application/xml; charset=utf-8" };
const NS = `xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"`;

const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const multistatus = (responses: { href: string; props: string }[]) =>
  new Response(
    `<?xml version="1.0" encoding="utf-8"?><d:multistatus ${NS}>${responses
      .map((r) => `<d:response><d:href>${r.href}</d:href><d:propstat><d:prop>${r.props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`)
      .join("")}</d:multistatus>`,
    { status: 207, headers: XML },
  );

export function createFakeCaldav(options: {
  origin: string;
  user: string;
  calendars: FakeCalendar[];
  authorize: (authorization: string | null) => boolean;
}) {
  const { origin, user } = options;
  const root = "/dav/cal/";
  const principal = `/dav/principal/${user}/`;
  const home = `/dav/cal/${user}/`;
  const collection = (slug: string) => `${home}${slug}/`;
  const objects = new Map<string, Map<string, string>>(options.calendars.map((c) => [collection(c.slug), new Map()]));
  const state = {
    /** Every request, with its Authorization header. */
    requests: [] as { method: string; url: string; authorization: string | null }[],
    /** Answer every request with 503 (server down). */
    down: false,
    fetch: undefined as unknown as FetchLike,
    /** Calendar URLs as the app stores them (connected_calendar.external_id). */
    calendarUrl: (slug: string) => `${origin}${collection(slug)}`,
    events: (slug: string) => [...(objects.get(collection(slug))?.values() ?? [])],
    addEvent(slug: string, name: string, ics: string) {
      objects.get(collection(slug))?.set(`${collection(slug)}${name}`, ics);
    },
  };

  const calendarProps = (c: FakeCalendar) =>
    `<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>${escapeXml(c.name)}</d:displayname>` +
    `<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>` +
    (c.color ? `<a:calendar-color>${c.color}</a:calendar-color>` : "");

  const propfind = (path: string, body: string) => {
    if (path === root && body.includes("current-user-principal")) {
      return multistatus([{ href: root, props: `<d:current-user-principal><d:href>${principal}</d:href></d:current-user-principal>` }]);
    }
    if (path === principal) return multistatus([{ href: principal, props: `<c:calendar-home-set><d:href>${home}</d:href></c:calendar-home-set>` }]);
    if (path === home) {
      return multistatus([
        { href: home, props: "<d:resourcetype><d:collection/></d:resourcetype>" },
        ...options.calendars.map((c) => ({ href: collection(c.slug), props: calendarProps(c) })),
      ]);
    }
    if (objects.has(path)) return multistatus([{ href: path, props: "" }]); // supported-report-set: none listed
    return new Response(null, { status: 404 });
  };

  const report = (path: string, body: string) => {
    const calendar = objects.get(path);
    if (!calendar) return new Response(null, { status: 404 });
    if (body.includes("calendar-multiget")) {
      const hrefs = [...body.matchAll(/<(?:\w+:)?href>([^<]+)<\/(?:\w+:)?href>/g)].map((m) => decodeURIComponent(m[1]));
      return multistatus(
        hrefs.filter((href) => calendar.has(href)).map((href) => ({ href, props: `<d:getetag>"1"</d:getetag><c:calendar-data>${escapeXml(calendar.get(href) ?? "")}</c:calendar-data>` })),
      );
    }
    return multistatus([...calendar.keys()].map((href) => ({ href, props: `<d:getetag>"1"</d:getetag>` })));
  };

  const write = (method: string, path: string, init: RequestInit, headers: Headers) => {
    const calendar = objects.get(path.slice(0, path.lastIndexOf("/") + 1));
    if (!calendar) return new Response(null, { status: 404 });
    if (method === "DELETE") return new Response(null, { status: calendar.delete(path) ? 204 : 404 });
    if (headers.get("if-none-match") === "*" && calendar.has(path)) return new Response(null, { status: 412 });
    const created = !calendar.has(path);
    calendar.set(path, String(init.body ?? ""));
    return new Response(null, { status: created ? 201 : 204 });
  };

  state.fetch = async (raw, init = {}) => {
    const url = new URL(raw);
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers);
    const authorization = headers.get("authorization");
    state.requests.push({ method, url: url.toString(), authorization });
    if (url.origin !== origin) throw new TypeError("fetch failed"); // nothing else exists here
    if (state.down) return new Response(null, { status: 503 });
    if (!options.authorize(authorization)) {
      return new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="fake", Basic realm="fake"' } });
    }
    const path = decodeURIComponent(url.pathname);
    const body = typeof init.body === "string" ? init.body : "";
    if (path === "/.well-known/caldav") return new Response(null, { status: 301, headers: { location: root } });
    if (method === "PROPFIND") return propfind(path, body);
    if (method === "REPORT") return report(path, body);
    if (method === "PUT" || method === "DELETE") return write(method, path, init, headers);
    return new Response(null, { status: 405 });
  };
  return state;
}
