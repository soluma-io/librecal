/** The dashboard panel's places. Pure: icons are names, mapped to glyphs in components/shell/nav-icons.ts. */
export type NavIcon = "home" | "bookings" | "event-types" | "availability" | "teams" | "routing-forms"
  | "calendars" | "webhooks" | "apps" | "overview" | "users" | "branding" | "theme" | "emails" | "platform";
export type NavNode = {
  href: string; label: string; icon?: NavIcon; count?: number; countLabel?: string;
  /** A quiet word after the label ("Default"). */ mark?: string;
  /** A dot after the label; the text is its accessible name. */ dot?: string;
  /** Current only on exactly this path. */ exact?: boolean;
  /** Also current on these paths when they carry no query (the default schedule on /availability). */ alsoAt?: string[];
  children?: NavNode[];
};
export type NavSection = { label?: string; items: NavNode[] };
export type NavInput = {
  counts: { upcoming: number; unconfirmed: number };
  schedules: readonly { id: string; name: string; isDefault: boolean }[];
  teams: readonly { id: string; name: string }[];
  invitations: number;
  forms: readonly { id: string; name: string; responses: number }[];
  isAdmin: boolean;
  brokenCalendars: boolean;
};
type At = { pathname: string; search: URLSearchParams };

const n = (count: number) => (count > 0 ? count : undefined);
const withCount = (node: NavNode, count: number | undefined, countLabel: string): NavNode =>
  count === undefined ? node : { ...node, count, countLabel };

export function buildNav(i: NavInput): NavSection[] {
  const tab = (t: string, label: string, count?: number, countLabel = "bookings") =>
    withCount({ href: `/bookings?tab=${t}`, label }, count, countLabel);
  const sections: NavSection[] = [
    { items: [
      { href: "/dashboard", label: "Home", icon: "home" },
      { href: "/bookings", label: "Bookings", icon: "bookings", children: [
        tab("upcoming", "Upcoming", n(i.counts.upcoming)),
        tab("unconfirmed", "Unconfirmed", n(i.counts.unconfirmed), "awaiting confirmation"),
        tab("past", "Past"), tab("cancelled", "Cancelled"),
      ] },
      { href: "/event-types", label: "Event types", icon: "event-types" },
      { href: "/availability", label: "Availability", icon: "availability", children: [
        ...i.schedules.map((s): NavNode => ({ href: `/availability/${s.id}`, label: s.name,
          ...(s.isDefault && { mark: "Default", alsoAt: ["/availability"] }) })),
        { href: "/availability/troubleshoot", label: "Troubleshooter" },
      ] },
      { href: "/teams", label: "Teams", icon: "teams", children: [
        ...i.teams.map((t): NavNode => ({ href: `/teams/${t.id}`, label: t.name })),
        ...(i.invitations > 0 ? [withCount({ href: "/teams?tab=invitations", label: "Invitations" }, i.invitations, "waiting")] : []),
      ] },
      { href: "/routing-forms", label: "Routing forms", icon: "routing-forms",
        children: i.forms.map((f) => withCount({ href: `/routing-forms/${f.id}`, label: f.name }, f.responses, "responses")) },
    ] },
    { label: "Integrations", items: [
      { href: "/settings/calendars", label: "Calendars", icon: "calendars", ...(i.brokenCalendars && { dot: "A calendar needs attention" }) },
      { href: "/settings/webhooks", label: "Webhooks", icon: "webhooks" },
      { href: "/settings/apps", label: "Connected apps", icon: "apps" },
    ] },
  ];
  if (i.isAdmin) sections.push({ label: "Administration", items: [
    { href: "/admin", label: "Overview", icon: "overview", exact: true },
    { href: "/admin/users", label: "Users", icon: "users" },
    { href: "/admin/branding", label: "Branding", icon: "branding" },
    { href: "/admin/theme", label: "Theme", icon: "theme" },
    { href: "/admin/emails", label: "Emails", icon: "emails" },
    { href: "/admin/platform", label: "Platform", icon: "platform" },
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
