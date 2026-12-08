/**
 * The sidebar's places (the layout standard's A2) and its pinned Settings row (A3). Pure: icons are names,
 * mapped to glyphs in components/shell/nav-icons.ts. One flat list, no nested items: a place's own
 * records (schedules, teams) are on its page. A count means "needs you", never a total; zero shows nothing.
 */
export type NavIcon = "home" | "bookings" | "event-types" | "routing-forms" | "availability" | "teams"
  | "calendars" | "settings";
export type NavNode = {
  href: string; label: string; icon: NavIcon;
  /** What needs this person here; the label after it is spoken ("3 to confirm"). */
  count?: number; countLabel?: string;
  /** Also current on these paths and everything under them. */
  alsoUnder?: string[];
};
export type NavInput = {
  /** Requests waiting for this person's confirmation, and their calendar connections that must be reconnected. */
  needs: { toConfirm: number; calendarsToReconnect: number };
  /** Whether this person manages a team; an admin always sees Teams (every team). */
  managesTeam: boolean;
  isAdmin: boolean;
};

/** The words of the sidebar: keys of `shell.nav`. The caller passes its translator, so this stays pure. */
export type NavKey =
  | "home" | "bookings" | "eventTypes" | "routingForms" | "availability" | "calendars" | "teams" | "settings"
  | "countToConfirm" | "countToReconnect";
export type NavText = (key: NavKey) => string;

const counted = (n: number, label: string) => (n > 0 ? { count: n, countLabel: label } : {});

/** Home first, then the work, at most seven places. */
export function buildNav(i: NavInput, t: NavText): NavNode[] {
  return [
    { href: "/home", label: t("home"), icon: "home" },
    { href: "/bookings", label: t("bookings"), icon: "bookings", ...counted(i.needs.toConfirm, t("countToConfirm")) },
    { href: "/event-types", label: t("eventTypes"), icon: "event-types" },
    { href: "/routing-forms", label: t("routingForms"), icon: "routing-forms" },
    { href: "/availability", label: t("availability"), icon: "availability" },
    { href: "/calendars", label: t("calendars"), icon: "calendars", ...counted(i.needs.calendarsToReconnect, t("countToReconnect")) },
    ...(i.isAdmin || i.managesTeam ? [{ href: "/teams", label: t("teams"), icon: "teams" as const }] : []),
  ];
}

/** The pinned row under the places. */
export const settingsNode = (t: NavText): NavNode => ({ href: "/settings", label: t("settings"), icon: "settings" });

type At = { pathname: string };
const pathMatch = (href: string, pathname: string) => pathname === href || pathname.startsWith(`${href}/`);

/** A place is current on its path and below it. */
export function isCurrent(node: NavNode, at: At): boolean {
  return pathMatch(node.href, at.pathname) || !!node.alsoUnder?.some((p) => pathMatch(p, at.pathname));
}

/** The picked place: what the top bar names. */
export function currentNode(nodes: NavNode[], at: At): NavNode | null {
  return nodes.find((n) => isCurrent(n, at)) ?? null;
}
