import { CalendarClock, Clock, LayoutGrid, type LucideIcon, Route, Settings, Tags, UsersRound, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import type { Database } from "@/db/client";
import type { TeamRow } from "../server/service";
import type { TeamActor } from "../server/access";

/**
 * The team page's registry (rules 13 and 14): its tabs, the top-bar actions each tab offers, the
 * Settings sections, and the path, for the two kinds of people who open it. Only an admin (in the
 * team or not) and the team's managers reach the page; anyone else gets the 404 page. Pure, so
 * the client view and the tests read the same rules; the server checks every action again.
 */

export const TEAM_TABS = ["event-types", "members", "availability", "schedules", "routing-forms", "workflows", "attributes", "settings"] as const;
export type TeamTabId = (typeof TEAM_TABS)[number];

/** Who is looking. `admin` is a server admin acting as one; `manager` manages this team; `inTeam` is a team member. */
export type TeamViewer = { admin: boolean; manager: boolean; inTeam: boolean };

/** The words of each tab: keys of `teams.page.tabs`. */
export const TAB_KEYS = {
  "event-types": "eventTypes",
  members: "members",
  availability: "availability",
  schedules: "schedules",
  "routing-forms": "routingForms",
  workflows: "workflows",
  attributes: "attributes",
  settings: "settings",
} as const satisfies Record<TeamTabId, string>;

/** Event types, Availability and Routing forms use the menu's glyphs for the same things. */
export const TAB_ICONS: Record<TeamTabId, LucideIcon> = {
  "event-types": LayoutGrid,
  members: UsersRound,
  availability: Clock,
  schedules: CalendarClock,
  "routing-forms": Route,
  workflows: Workflow,
  attributes: Tags,
  settings: Settings,
};

/** Admins and managers see the same eight tabs; what differs is inside them. */
export function teamTabs(viewer: TeamViewer): readonly TeamTabId[] {
  return viewer.admin || viewer.manager ? TEAM_TABS : [];
}

/** The tab an address names (`?tab=`), else Event types, as ConfigTabs reads it. */
export function tabFrom(value: string | undefined): TeamTabId {
  return TEAM_TABS.find((tab) => tab === value) ?? "event-types";
}

/** A tab's own address: Event types is the team's bare address. */
export function teamTabHref(teamId: string, tab: TeamTabId): string {
  return tab === "event-types" ? `/teams/${teamId}` : `/teams/${teamId}?tab=${tab}`;
}

/** The actions a tab may put in the top bar, in their order. */
export type TeamAction =
  | "new-event-type"
  | "add-member"
  | "invite"
  | "new-schedule"
  | "new-form"
  | "new-workflow"
  | "attributes-menu";

/**
 * What each tab offers in the top bar. Adding people to the team (Add member, Invite) is an
 * admin's; everything else runs how the team works, so managers have it too.
 */
export function tabActions(viewer: TeamViewer, tab: TeamTabId): readonly TeamAction[] {
  switch (tab) {
    case "event-types":
      return ["new-event-type"];
    case "members":
      return viewer.admin ? ["add-member", "invite"] : [];
    case "schedules":
      return ["new-schedule"];
    case "routing-forms":
      return ["new-form"];
    case "workflows":
      return ["new-workflow"];
    case "attributes":
      return ["attributes-menu"];
    default:
      return [];
  }
}

/** The Settings tab's sections, top to bottom. */
export type SettingsSection = "name-url" | "logo-colour" | "private" | "limits" | "webhooks" | "danger";

/**
 * An admin decides what the team is and where its data may go: name and URL, logo and colour,
 * private, limits, the team's webhooks, then the Danger zone. A manager sets the limits only.
 */
export function settingsSections(viewer: TeamViewer): readonly SettingsSection[] {
  if (viewer.admin) return ["name-url", "logo-colour", "private", "limits", "webhooks", "danger"];
  return viewer.manager ? ["limits"] : [];
}

/** Where the team's webhooks are kept: Administration > Integrations > Webhooks, filtered to the team. */
export const teamWebhooksHref = (teamId: string) => `/admin/integrations?tab=webhooks&scope=team:${teamId}`;

/** The path before the team's name: an admin's reads Administration / Teams, a manager's Teams (the teams they manage). */
export function teamCrumbs(viewer: TeamViewer): readonly { key: "administration" | "teams"; href?: string }[] {
  return viewer.admin ? [{ key: "administration" }, { key: "teams", href: "/admin/teams" }] : [{ key: "teams", href: "/teams" }];
}

/** An admin who is not in the team gets one quiet line with Add me. */
export const showsJoinLine = (viewer: TeamViewer) => viewer.admin && !viewer.inTeam;

// ------------------------------------------------------------------ what each tab hands the page

/** What every tab's loader gets: the team, who is looking and how they act, and the address's query. */
export type TeamTabContext = {
  db: Database;
  actor: TeamActor;
  viewer: TeamViewer;
  team: TeamRow;
  user: { id: string; timeZone: string; weekStart: number };
  query: Readonly<Record<string, string | undefined>>;
  appUrl: string;
};

/**
 * A tab's part of the page: its column, the top-bar actions it implements (only those
 * `tabActions` grants are drawn) and a sheet of its own, shown while the tab is open.
 * `menuItems`: items the tab puts at the top of the team's ⋮ while it is open.
 */
export type TeamPanel = { content: ReactNode; actions?: Partial<Record<TeamAction, ReactNode>>; menuItems?: ReactNode; sheet?: ReactNode };
