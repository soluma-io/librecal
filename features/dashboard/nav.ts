/** The dashboard panel's places. Pure: icons are names, mapped to glyphs in components/shell/nav-icons.ts. */
export type NavIcon = "home" | "bookings" | "event-types" | "availability" | "teams" | "routing-forms"
  | "calendars" | "webhooks" | "apps" | "users" | "branding" | "integrations";
export type NavNode = {
  href: string; label: string; icon?: NavIcon; count?: number; countLabel?: string;
  /** A quiet word after the label ("Default"). */ mark?: string;
  /** A dot after the label; the text is its accessible name. */ dot?: string;
  /** Current only on exactly this path. */ exact?: boolean;
  /** Also current on these paths when they carry no query (the default schedule on /availability). */ alsoAt?: string[];
  /** Also current on these paths and everything under them (an admin's team pages, for Administration > Teams). */ alsoUnder?: string[];
  children?: NavNode[];
};
export type NavSection = { label?: string; items: NavNode[] };
export type NavInput = {
  counts: { upcoming: number; unconfirmed: number };
  schedules: readonly { id: string; name: string; isDefault: boolean }[];
  /** The teams this person manages. A member who manages one gets Teams; an admin reaches teams through Administration. */
  managedTeams?: readonly { id: string; name: string }[];
  isAdmin: boolean;
  brokenCalendars: boolean;
  /** Not shown any more: being in a team, invitations (a Home card) and personal forms (Routing forms' own page). */
  teams?: unknown; invitations?: unknown; forms?: unknown;
};
type At = { pathname: string; search: URLSearchParams };

/** The words of the panel: keys of `shell.nav`. The caller passes its translator, so this stays pure. */
export type NavKey =
  | "home" | "bookings" | "upcoming" | "unconfirmed" | "past" | "cancelled" | "eventTypes" | "availability" | "default"
  | "troubleshooter" | "teams" | "routingForms" | "integrations" | "calendars" | "administration" | "users" | "branding"
  | "calendarNeedsAttention" | "countBookings" | "countAwaitingConfirmation";
export type NavText = (key: NavKey) => string;

const n = (count: number) => (count > 0 ? count : undefined);
const withCount = (node: NavNode, count: number | undefined, countLabel: string): NavNode =>
  count === undefined ? node : { ...node, count, countLabel };

export function buildNav(i: NavInput, t: NavText): NavSection[] {
  const tab = (id: string, label: string, count?: number, countLabel = t("countBookings")) =>
    withCount({ href: `/bookings?tab=${id}`, label }, count, countLabel);
  const managed = i.isAdmin ? [] : (i.managedTeams ?? []);
  const sections: NavSection[] = [
    { items: [
      { href: "/dashboard", label: t("home"), icon: "home" },
      { href: "/bookings", label: t("bookings"), icon: "bookings", children: [
        tab("upcoming", t("upcoming"), n(i.counts.upcoming)),
        tab("unconfirmed", t("unconfirmed"), n(i.counts.unconfirmed), t("countAwaitingConfirmation")),
        tab("past", t("past")), tab("cancelled", t("cancelled")),
      ] },
      { href: "/event-types", label: t("eventTypes"), icon: "event-types", children: [
        { href: "/routing-forms", label: t("routingForms") },
      ] },
      { href: "/availability", label: t("availability"), icon: "availability", children: [
        ...i.schedules.map((s): NavNode => ({ href: `/availability/${s.id}`, label: s.name,
          ...(s.isDefault && { mark: t("default"), alsoAt: ["/availability"] }) })),
        { href: "/availability/troubleshoot", label: t("troubleshooter") },
      ] },
      { href: "/settings/calendars", label: t("calendars"), icon: "calendars", ...(i.brokenCalendars && { dot: t("calendarNeedsAttention") }) },
      // A manager has no list of teams to open, so the item opens the first team they manage.
      ...(managed.length > 0 ? [{ href: `/teams/${managed[0].id}`, label: t("teams"), icon: "teams" as const,
        children: managed.map((team): NavNode => ({ href: `/teams/${team.id}`, label: team.name })) }] : []),
    ] },
  ];
  if (i.isAdmin) sections.push({ label: t("administration"), items: [
    { href: "/admin/teams", label: t("teams"), icon: "teams", alsoUnder: ["/teams"] },
    { href: "/admin/users", label: t("users"), icon: "users" },
    { href: "/admin/branding", label: t("branding"), icon: "branding" },
    { href: "/admin/integrations", label: t("integrations"), icon: "integrations" },
  ] });
  return sections;
}

/** A query left out of the URL means this value. */
const DEFAULT_QUERY: Record<string, Record<string, string>> = { "/bookings": { tab: "upcoming" } };
const pathMatch = (href: string, pathname: string) => pathname === href || pathname.startsWith(`${href}/`);

/** A child with a query is current on its path with that query; a parent only when none of its children is. */
export function isCurrent(node: NavNode, at: At): boolean {
  const [path, query] = node.href.split("?");
  if (node.alsoAt?.includes(at.pathname) && at.search.size === 0) return true;
  if (node.alsoUnder?.some((p) => pathMatch(p, at.pathname))) return true;
  if (query) {
    return at.pathname === path && [...new URLSearchParams(query)].every(([k, v]) => (at.search.get(k) ?? DEFAULT_QUERY[path]?.[k]) === v);
  }
  if (node.exact) return at.pathname === path;
  if (node.children?.length) return pathMatch(path, at.pathname) && !node.children.some((c) => isCurrent(c, at));
  return pathMatch(path, at.pathname);
}

/** A parent shows its children only while it or one of them is current. */
export function isOpen(node: NavNode, at: At): boolean {
  return !!node.children?.length && (isCurrent(node, at) || node.children.some((c) => isCurrent(c, at)));
}

/** The picked place: what the top bar names, with the parent whose icon a child borrows. */
export function currentNode(sections: NavSection[], at: At): { node: NavNode; parent: NavNode | null } | null {
  for (const item of sections.flatMap((s) => s.items)) {
    const child = item.children?.find((c) => isCurrent(c, at));
    if (child) return { node: child, parent: item };
    if (isCurrent(item, at)) return { node: item, parent: null };
  }
  return null;
}
