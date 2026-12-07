/** The dashboard panel's places. Pure: icons are names, mapped to glyphs in components/shell/nav-icons.ts. */
export type NavIcon = "home" | "bookings" | "event-types" | "availability" | "teams"
  | "calendars" | "webhooks" | "apps" | "users" | "branding" | "integrations" | "payments";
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
};
type At = { pathname: string; search: URLSearchParams };

/** The words of the panel: keys of `shell.nav`. The caller passes its translator, so this stays pure. */
export type NavKey =
  | "home" | "bookings" | "eventTypes" | "availability" | "default" | "troubleshooter" | "teams" | "routingForms"
  | "integrations" | "calendars" | "administration" | "users" | "branding" | "payments" | "calendarNeedsAttention" | "countUpcoming";
export type NavText = (key: NavKey) => string;

export function buildNav(i: NavInput, t: NavText): NavSection[] {
  // One item: its views are tabs on the page. Its count is the Upcoming tab's, which already holds the
  // requests awaiting confirmation (Unconfirmed is a part of it), so nothing is counted twice.
  const upcoming = i.counts.upcoming;
  const managed = i.isAdmin ? [] : (i.managedTeams ?? []);
  const sections: NavSection[] = [
    { items: [
      { href: "/home", label: t("home"), icon: "home" },
      { href: "/bookings", label: t("bookings"), icon: "bookings",
        ...(upcoming > 0 && { count: upcoming, countLabel: t("countUpcoming") }) },
      { href: "/event-types", label: t("eventTypes"), icon: "event-types", children: [
        { href: "/routing-forms", label: t("routingForms") },
      ] },
      { href: "/availability", label: t("availability"), icon: "availability", children: [
        ...i.schedules.map((s): NavNode => ({ href: `/availability/${s.id}`, label: s.name,
          ...(s.isDefault && { mark: t("default"), alsoAt: ["/availability"] }) })),
        { href: "/availability/troubleshoot", label: t("troubleshooter") },
      ] },
      { href: "/calendars", label: t("calendars"), icon: "calendars", ...(i.brokenCalendars && { dot: t("calendarNeedsAttention") }) },
      // A manager's teams: the item opens the list of them, each child opens one.
      ...(managed.length > 0 ? [{ href: "/teams", label: t("teams"), icon: "teams" as const,
        children: managed.map((team): NavNode => ({ href: `/teams/${team.id}`, label: team.name })) }] : []),
    ] },
  ];
  if (i.isAdmin) sections.push({ label: t("administration"), items: [
    { href: "/admin/teams", label: t("teams"), icon: "teams", alsoUnder: ["/teams"] },
    { href: "/admin/users", label: t("users"), icon: "users" },
    { href: "/admin/branding", label: t("branding"), icon: "branding" },
    { href: "/admin/integrations", label: t("integrations"), icon: "integrations" },
    // Interim: Payments lives at Settings > Payments; until Settings has its sections, Administration links it.
    { href: "/settings/payments", label: t("payments"), icon: "payments" },
  ] });
  return sections;
}

const pathMatch = (href: string, pathname: string) => pathname === href || pathname.startsWith(`${href}/`);

/** A place is current on its path and below it; a parent only when none of its children is. */
export function isCurrent(node: NavNode, at: At): boolean {
  const path = node.href;
  if (node.alsoAt?.includes(at.pathname) && at.search.size === 0) return true;
  if (node.alsoUnder?.some((p) => pathMatch(p, at.pathname))) return true;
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
