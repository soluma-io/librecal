import { drizzle } from "drizzle-orm/node-postgres";
import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";
import deAdminTeams from "@/messages/de/admin-teams.json";
import deCommon from "@/messages/de/common.json";
import deShell from "@/messages/de/shell.json";
import deUi from "@/messages/de/ui.json";
import enAdminTeams from "@/messages/en/admin-teams.json";
import enCommon from "@/messages/en/common.json";
import enShell from "@/messages/en/shell.json";
import enUi from "@/messages/en/ui.json";
import { TeamsList } from "../components/teams-list";
import { NewTeamSheet } from "../components/new-team-sheet";
import { type AdminTeamRow, parseTeamFilter, teamsQuery, toRow } from "./list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({ createTeamAction: vi.fn() }));

const db = drizzle.mock({ schema, casing: "snake_case" });

const MESSAGES = {
  en: { adminTeams: enAdminTeams, ui: enUi, common: enCommon, shell: enShell },
  de: { adminTeams: deAdminTeams, ui: deUi, common: deCommon, shell: deShell },
};
const html = (node: ReactNode, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale] } as ComponentProps<typeof NextIntlClientProvider>, node));

const row = (over: Partial<AdminTeamRow> = {}): AdminTeamRow => ({
  id: "t1",
  name: "Sales",
  slug: "sales",
  logoUrl: null,
  isPrivate: false,
  members: 4,
  managers: ["Ada Byron", "Ben Li"],
  eventTypes: 2,
  ...over,
});

describe("parseTeamFilter", () => {
  it("reads the search, trimmed and capped at 100 characters", () => {
    expect(parseTeamFilter({ q: "  sales " })).toEqual({ query: "sales" });
    expect(parseTeamFilter({ q: ["first", "second"] })).toEqual({ query: "first" });
    expect(parseTeamFilter({ q: "x".repeat(150) }).query).toHaveLength(100);
  });

  it("has no query when the search is empty or missing", () => {
    expect(parseTeamFilter({})).toEqual({ query: undefined });
    expect(parseTeamFilter({ q: "   " })).toEqual({ query: undefined });
  });
});

describe("teamsQuery", () => {
  it("lists every team by name, with no membership of the admin required", () => {
    const { sql } = teamsQuery(db, {}).toSQL();
    expect(sql).toMatch(/from "team"/);
    expect(sql).toMatch(/left join/);
    expect(sql).toMatch(/"types"\."team_id" = "team"\."id" order by/);
    expect(sql).toMatch(/order by lower\("team"\."name"\), "team"\."id"/);
  });

  it("counts members and names the managers from the manager flag, in one grouped pass", () => {
    const { sql } = teamsQuery(db, {}).toSQL();
    expect(sql).toMatch(/count\(\*\)/);
    expect(sql).toMatch(/filter \(where "membership"\."is_manager"\)/);
    expect(sql).toMatch(/group by "membership"\."team_id"/);
  });

  it("counts the team's own event types, not members' managed copies", () => {
    const { sql } = teamsQuery(db, {}).toSQL();
    expect(sql).toMatch(/"event_type"\."team_id" is not null and "event_type"\."parent_id" is null/);
    expect(sql).toMatch(/group by "event_type"\."team_id"/);
  });

  it("searches the name and the URL, matching % and _ literally", () => {
    const { sql, params } = teamsQuery(db, { query: "50%_off" }).toSQL();
    expect(sql).toMatch(/where \("team"\."name" ilike \$\d+ or "team"\."slug" ilike \$\d+\)/);
    expect(params).toEqual(["%50\\%\\_off%", "%50\\%\\_off%"]);
  });
});

describe("teamsQuery for a manager", () => {
  it("lists only the teams asked for", () => {
    const { sql, params } = teamsQuery(db, { teamIds: ["t1", "t2"] }).toSQL();
    expect(sql).toMatch(/"team"\."id" in \(\$\d+, \$\d+\)/);
    expect(params).toEqual(["t1", "t2"]);
  });
});

describe("toRow", () => {
  it("reads a team nobody is in as zero members, no managers and no event types", () => {
    expect(
      toRow({ id: "t1", name: "Empty", slug: "empty", logoUrl: null, isPrivate: true, members: null, managers: null, eventTypes: null }),
    ).toEqual({ id: "t1", name: "Empty", slug: "empty", logoUrl: null, isPrivate: true, members: 0, managers: [], eventTypes: 0 });
  });

  it("keeps the counts and the managers' names", () => {
    expect(toRow({ ...row(), members: 3, managers: ["Ada"], eventTypes: 5 })).toMatchObject({ members: 3, managers: ["Ada"], eventTypes: 5 });
  });
});

describe("TeamsList", () => {
  it("draws the columns Name, Members, Managers, Event types, Private", () => {
    const out = html(createElement(TeamsList, { rows: [row()] }));
    const headers = [...out.matchAll(/role="columnheader"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(headers.slice(0, 5)).toEqual(["Name", "Members", "Managers", "Event types", "Private"]);
  });

  it("opens each team's page from its row", () => {
    const out = html(createElement(TeamsList, { rows: [row({ id: "abc", name: "Support" })] }));
    expect(out).toContain('href="/teams/abc"');
    expect(out).toContain('aria-label="Open Support"');
  });

  it("shows the counts, the managers by name and whether the team is private", () => {
    const out = html(createElement(TeamsList, { rows: [row({ isPrivate: true }), row({ id: "t2", name: "Ops", managers: [], isPrivate: false })] }));
    expect(out).toContain("Ada Byron, Ben Li");
    expect(out).toContain(">None<");
    expect(out).toMatch(/>Yes</);
    expect(out).toMatch(/>No</);
  });

  it("has a search field the column's width, and no filter it does not have", () => {
    const out = html(createElement(TeamsList, { rows: [row()], query: "sal" }));
    expect(out).toContain('role="search"');
    expect(out).toContain('value="sal"');
    expect(out).not.toContain("Filter");
  });

  it("shows the standard empty state when there are no teams, and one quiet line when none match", () => {
    const none = html(createElement(TeamsList, { rows: [] }));
    expect(none).toContain("data-empty-state");
    expect(none).toContain("No teams yet");
    const unmatched = html(createElement(TeamsList, { rows: [], query: "zzz" }));
    expect(unmatched).not.toContain("data-empty-state");
    expect(unmatched).toContain("No teams match your search.");
  });

  it("shows the team's public address on its own line under the name, never broken inside: too long for the line, it ends in … with the whole address in its title", () => {
    const out = html(createElement(TeamsList, { rows: [row({ name: "Customer success", slug: "customer-success-emea" })] }));
    expect(out).toContain(">Customer success<");
    expect(out).toMatch(/<span title="\/team\/customer-success-emea" class="[^"]*truncate[^"]*">\/team\/customer-success-emea<\/span>/);
    expect(out).not.toContain("break-all");
  });

  it("for a manager, names the teams as theirs and has no search", () => {
    const out = html(createElement(TeamsList, { rows: [row({ id: "abc", name: "Support" })], managed: true }));
    expect(out).toContain("Teams you manage");
    expect(out).not.toContain('role="search"');
    expect(out).toContain('href="/teams/abc"');
  });

  it("reads in German", () => {
    const out = html(createElement(TeamsList, { rows: [row()] }), "de");
    expect(out).toContain("Mitglieder");
    expect(out).toContain("Terminarten");
  });
});

describe("NewTeamSheet", () => {
  const sheet = (locale: "en" | "de" = "en") => html(createElement(NewTeamSheet, { appUrl: "https://cal.example", closeHref: "/admin/teams" }), locale);

  it("asks for a name, a URL and Private, with Private off", () => {
    const out = sheet();
    expect(out).toContain('id="new-team-name"');
    expect(out).toContain('id="new-team-slug"');
    expect(out).toMatch(/role="switch"[^>]*aria-checked="false"[^>]*id="new-team-private"|id="new-team-private"[^>]*aria-checked="false"/);
    expect(out).toContain("https://cal.example/team/");
  });

  it("creates from the footer, and closes back to the list", () => {
    const out = sheet();
    expect(out).toMatch(/data-shell="sheet-foot"[\s\S]*Create team/);
    expect(out).toContain('href="/admin/teams"');
  });

  it("reads in German", () => expect(sheet("de")).toContain("Team erstellen"));
});

describe("admin-teams messages", () => {
  it("are complete in en and de", () => expectNamespaceComplete("adminTeams"));
  it("catalog the server text of the actions", () => expectServerTextCataloged(["features/admin-teams/server/actions.ts"], "adminTeams"));
});
