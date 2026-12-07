const PROTECTED_PREFIXES = ["/admin", "/settings", "/event-types", "/availability", "/bookings", "/teams", "/routing-forms"];

/**
 * App pages with nothing below them. Only the page itself is protected: before 0.13 `home` and
 * `calendars` were free usernames, and such a person's event pages (`/home/<slug>`) stay public.
 */
const PROTECTED_PAGES = ["/home", "/calendars"];

/** Whether a dashboard route needs a session cookie (the proxy's optimistic check). */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PAGES.includes(pathname) || PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
