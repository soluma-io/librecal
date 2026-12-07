import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "use-intl/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import type { TeamTabContext } from "@/features/teams/components/team-tabs";
import { TeamError } from "@/features/teams/server/access";
import { NAMESPACES } from "@/lib/i18n/config";
import { hasServerText, serverTextTable } from "@/lib/i18n/server-text";
import { collectServerText, expectNamespaceComplete } from "@/lib/i18n/testing";
import deAttributes from "@/messages/de/attributes.json";
import deCommon from "@/messages/de/common.json";
import deShell from "@/messages/de/shell.json";
import deUi from "@/messages/de/ui.json";
import enAttributes from "@/messages/en/attributes.json";
import enCommon from "@/messages/en/common.json";
import enShell from "@/messages/en/shell.json";
import enUi from "@/messages/en/ui.json";
import type { AttributeView } from "../server/service";
import {
  type AttributeDef,
  checkDraft,
  checkMemberDraft,
  draftField,
  draftOf,
  draftPayload,
  keyFrom,
  memberDraftOf,
  memberPayload,
  memberSummary,
} from "./attribute-draft";
import { attributesTab } from "./attributes-tab";
import { MemberAttributesSheet, MemberAttributeValues } from "./member-values";

const MESSAGES = {
  en: { attributes: enAttributes, ui: enUi, common: enCommon, shell: enShell },
  de: { attributes: deAttributes, ui: deUi, common: deCommon, shell: deShell },
};
let locale: "en" | "de" = "en";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as never }),
}));
vi.mock("../server/actions", () => ({
  saveAttributeAction: vi.fn(),
  deleteAttributeAction: vi.fn(),
  setMemberAttributesAction: vi.fn(),
  importAttributesCsvAction: vi.fn(),
  exportAttributesCsvAction: vi.fn(),
}));
const listAttributes = vi.fn<(db: unknown, actor: unknown, teamId: string) => Promise<AttributeView[]>>();
vi.mock("../server/service", () => ({ listAttributes: (...args: [unknown, unknown, string]) => listAttributes(...args) }));

const html = (node: ReactNode) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale] } as ComponentProps<typeof NextIntlClientProvider>, node));

const at = new Date("2026-12-01T00:00:00Z");
const view = (over: Partial<AttributeView>): AttributeView => ({
  id: "a1",
  teamId: "t1",
  name: "Region",
  slug: "region",
  type: "multi_select",
  position: 0,
  createdAt: at,
  options: [],
  ...over,
});
const REGION = view({ id: "a1", name: "Region", slug: "region", type: "multi_select", options: [{ id: "o1", value: "EMEA" }, { id: "o2", value: "APAC" }] });
const LEVEL = view({ id: "a2", name: "Level", slug: "level", type: "number", position: 1 });

const ctx = (query: Record<string, string> = {}, viewer = { admin: false, manager: true, inTeam: true }): TeamTabContext => ({
  db: {} as Database,
  actor: { id: "u-manager", role: "user" },
  viewer,
  team: { id: "t1", name: "Support", slug: "support" } as TeamTabContext["team"],
  user: { id: "u-manager", timeZone: "UTC", weekStart: 1 },
  query: { tab: "attributes", ...query },
  appUrl: "https://cal.example",
});

const panelHtml = async (query: Record<string, string> = {}) => {
  const panel = await attributesTab(ctx(query));
  return {
    content: html(panel.content),
    actions: html(panel.actions?.["attributes-menu"] ?? null),
    sheet: panel.sheet ? html(panel.sheet) : "",
  };
};

beforeEach(() => {
  locale = "en";
  listAttributes.mockReset();
  listAttributes.mockResolvedValue([REGION, LEVEL]);
});

describe("the Attributes tab", () => {
  it("reads the attributes as the viewer, so the service's manage check applies", async () => {
    await attributesTab(ctx());
    expect(listAttributes).toHaveBeenCalledWith(expect.anything(), { id: "u-manager", role: "user" }, "t1");
  });

  it("lets a refusal through to the page (a member who does not manage the team gets the 404 page)", async () => {
    listAttributes.mockRejectedValue(new TeamError("FORBIDDEN"));
    await expect(attributesTab(ctx({}, { admin: false, manager: false, inTeam: true }))).rejects.toBeInstanceOf(TeamError);
  });

  it("lists each attribute with its key, type and options; a row opens the attribute", async () => {
    const { content } = await panelHtml();
    expect(content).toContain("Attributes");
    expect(content).toContain('aria-label="Team attributes"');
    for (const column of ["Name", "Key", "Type", "Options"]) expect(content).toContain(column);
    expect(content).toContain("Region");
    expect(content).toContain(">region<");
    expect(content).toContain("Multiple select");
    expect(content).toContain("EMEA, APAC");
    expect(content).toContain("Number");
    expect(content).toContain('href="/teams/t1?tab=attributes&amp;attribute=a1"');
    expect(content).toContain('aria-label="Open Level"');
    expect(content.indexOf("Region")).toBeLessThan(content.indexOf("Level"));
  });

  it("says so in one quiet line when the team has none", async () => {
    listAttributes.mockResolvedValue([]);
    const { content } = await panelHtml();
    expect(content).toContain("No attributes");
    expect(content).not.toContain('role="row" class="relative');
  });

  it("puts New attribute and a ⋮ for Import CSV and Export CSV in the top bar", async () => {
    const { actions } = await panelHtml();
    expect(actions).toContain('href="/teams/t1?tab=attributes&amp;attribute=new"');
    expect(actions).toContain("New attribute");
    expect(actions).toContain('aria-label="Import and export"');
  });

  it("gives an admin the same tab as a manager", async () => {
    const manager = await attributesTab(ctx());
    const admin = await attributesTab(ctx({}, { admin: true, manager: false, inTeam: false }));
    expect(html(admin.content)).toBe(html(manager.content));
    expect(Object.keys(admin.actions ?? {})).toEqual(Object.keys(manager.actions ?? {}));
  });

  it("has no sheet on the bare tab, nor for an attribute that is gone", async () => {
    expect((await panelHtml()).sheet).toBe("");
    expect((await panelHtml({ attribute: "gone" })).sheet).toBe("");
  });

  it("opens an empty sheet for a new attribute, with Save in the footer", async () => {
    const { sheet } = await panelHtml({ attribute: "new" });
    expect(sheet).toContain("New attribute");
    expect(sheet).toContain('data-shell="sheet-foot"');
    expect(sheet).toContain("Save");
    expect(sheet).toMatch(/id="attribute-name" required="" maxLength="60" autofocus="" value=""/);
    expect(sheet).not.toContain("More actions for this attribute");
  });

  it("opens an attribute with its name, key, type and options, and Delete behind the footer's ⋮", async () => {
    const { sheet } = await panelHtml({ attribute: "a1" });
    expect(sheet).toContain('value="Region"');
    expect(sheet).toContain('value="region"');
    expect(sheet).toContain('value="EMEA"');
    expect(sheet).toContain('value="APAC"');
    expect(sheet).toContain('aria-label="Remove option 2"');
    expect(sheet).toContain("Add option");
    expect(sheet).toContain('aria-label="More actions for this attribute"');
  });

  it("shows no options for a text or number attribute", async () => {
    const { sheet } = await panelHtml({ attribute: "a2" });
    expect(sheet).toContain('value="Level"');
    expect(sheet).not.toContain("Add option");
  });

  it("opens Import CSV with this team's columns", async () => {
    const { sheet } = await panelHtml({ attributes: "import" });
    expect(sheet).toContain("Import attributes");
    expect(sheet).toContain("email,region,level");
    expect(sheet).toContain('type="file"');
    expect(sheet).toContain('name="file"');
    expect(sheet).toContain("Import");
  });

  it("reads in German", async () => {
    locale = "de";
    const { content, actions, sheet } = await panelHtml({ attribute: "a1" });
    expect(content).toContain("Attribute");
    expect(content).toContain("Schlüssel");
    expect(content).toContain("Mehrfachauswahl");
    expect(actions).toContain("Neues Attribut");
    expect(actions).toContain('aria-label="Import und Export"');
    expect(sheet).toContain("Speichern");
    expect(sheet).toContain("Option hinzufügen");
  });
});

describe("an attribute's draft", () => {
  it("makes a key from a name", () => {
    expect(keyFrom("Region")).toBe("region");
    expect(keyFrom("Région EMEA")).toBe("region_emea");
    expect(keyFrom("Größe (cm)")).toBe("grosse_cm");
    expect(keyFrom("2nd language")).toBe("a_2nd_language");
    expect(keyFrom("  ")).toBe("");
    expect(keyFrom("x".repeat(60))).toHaveLength(40);
    expect(keyFrom(`${"a".repeat(39)} b`)).toBe("a".repeat(39));
  });

  it("checks what the server checks", () => {
    const ok = { name: "Region", slug: "region", type: "single_select" as const, options: [{ key: "1", value: "EMEA" }] };
    expect(checkDraft(ok)).toEqual({});
    expect(checkDraft({ ...ok, name: " " })).toEqual({ name: "nameRequired" });
    expect(checkDraft({ ...ok, name: "x".repeat(61) })).toEqual({ name: "nameTooLong" });
    expect(checkDraft({ ...ok, slug: "Region" })).toEqual({ slug: "keyFormat" });
    expect(checkDraft({ ...ok, slug: "1st" })).toEqual({ slug: "keyFormat" });
    expect(checkDraft({ ...ok, options: [] })).toEqual({ options: "optionsRequired" });
    expect(
      checkDraft({ ...ok, options: [{ key: "1", value: "" }, { key: "2", value: "A|B" }, { key: "3", value: "emea" }, { key: "4", value: "EMEA" }] }),
    ).toEqual({ "options.0": "optionEmpty", "options.1": "optionReserved", "options.3": "optionTwice" });
    // A text attribute ignores option rows left over from a select.
    expect(checkDraft({ ...ok, type: "text", options: [{ key: "1", value: "" }] })).toEqual({});
  });

  it("sends options only for a select, keeping the ids of stored options", () => {
    const draft = draftOf({ id: "a1", name: "Region", slug: "region", type: "multi_select", options: [{ id: "o1", value: "EMEA" }] });
    draft.options.push({ key: "new-1", value: " APAC " });
    expect(draftPayload(draft)).toEqual({ name: "Region", slug: "region", type: "multi_select", options: [{ id: "o1", value: "EMEA" }, { value: "APAC" }] });
    expect(draftPayload({ ...draft, type: "text" }).options).toEqual([]);
  });

  it("maps a server error on an option's value to its row", () => {
    expect(draftField("options.2.value")).toBe("options.2");
    expect(draftField("slug")).toBe("slug");
  });
});

// ------------------------------------------------------------------ what the Members tab uses

const DEFS: AttributeDef[] = [
  { id: "a1", name: "Region", slug: "region", type: "multi_select", options: [{ id: "o1", value: "EMEA" }, { id: "o2", value: "APAC" }] },
  { id: "a2", name: "Level", slug: "level", type: "number", options: [] },
  { id: "a3", name: "Team lead", slug: "lead", type: "single_select", options: [{ id: "o3", value: "Yes" }, { id: "o4", value: "No" }] },
  { id: "a4", name: "Note", slug: "note", type: "text", options: [] },
];
const VALUES = [
  { attributeId: "a1", optionId: "o2", value: null, weight: 50 },
  { attributeId: "a1", optionId: "o1", value: null, weight: null },
  { attributeId: "a2", optionId: null, value: "3", weight: null },
  { attributeId: "a3", optionId: "o4", value: null, weight: null },
];

describe("a member's values", () => {
  it("round-trips through the draft unchanged, weights included", () => {
    const draft = memberDraftOf(DEFS, VALUES);
    expect(draft.a1.picked).toEqual({ o1: "", o2: "50" });
    expect(draft.a2.text).toBe("3");
    expect(draft.a4).toEqual({ text: "", picked: {} });
    expect(memberPayload(DEFS, draft)).toEqual([
      { attributeId: "a1", optionId: "o1", value: null, weight: null },
      { attributeId: "a1", optionId: "o2", value: null, weight: 50 },
      { attributeId: "a2", optionId: null, value: "3", weight: null },
      { attributeId: "a3", optionId: "o4", value: null, weight: null },
    ]);
  });

  it("drops an emptied field and checks numbers and weights", () => {
    const draft = memberDraftOf(DEFS, VALUES);
    draft.a2.text = " ";
    expect(memberPayload(DEFS, draft).some((v) => v.attributeId === "a2")).toBe(false);
    draft.a2.text = "three";
    draft.a1.picked.o1 = "0";
    draft.a1.picked.o2 = "1000";
    draft.a4.text = "x".repeat(201);
    expect(checkMemberDraft(DEFS, draft)).toEqual({ a2: "notANumber", "a1.o1": "weightRange", a4: "valueTooLong" });
  });

  it("sums a member's values up for the Members table", () => {
    expect(memberSummary(DEFS, VALUES)).toEqual([
      { attributeId: "a1", name: "Region", text: "EMEA, APAC" },
      { attributeId: "a2", name: "Level", text: "3" },
      { attributeId: "a3", name: "Team lead", text: "No" },
    ]);
    const cell = html(<MemberAttributeValues attributes={DEFS} values={VALUES} />);
    expect(cell).toContain("EMEA, APAC · 3 · No");
    expect(cell).toContain('title="Region: EMEA, APAC\nLevel: 3\nTeam lead: No"');
    expect(html(<MemberAttributeValues attributes={DEFS} values={[]} />)).toBe("");
  });

  it("draws a sheet with a field per attribute and the member's values", () => {
    const sheet = html(<MemberAttributesSheet teamId="t1" member={{ id: "u2", name: "Ada" }} attributes={DEFS} values={VALUES} closeHref="/teams/t1?tab=members" />);
    expect(sheet).toContain("Attributes of Ada");
    expect(sheet).toContain("Region");
    expect(sheet).toContain('aria-label="Weight for APAC"');
    expect(sheet).toContain('value="50"');
    expect(sheet).toContain('value="3"');
    expect(sheet).toContain("Save");
  });

  it("says where to add attributes when the team has none, with nothing to save", () => {
    const sheet = html(<MemberAttributesSheet teamId="t1" member={{ id: "u2", name: "Ada" }} attributes={[]} values={[]} closeHref="/teams/t1?tab=members" />);
    expect(sheet).toContain("This team has no attributes yet.");
    expect(sheet).not.toContain('data-shell="sheet-foot"');
  });
});

describe("attributes in en and de", () => {
  it("is complete", () => expectNamespaceComplete("attributes"));

  it("translates every line the CSV import can refuse", () => {
    const table = serverTextTable("de", NAMESPACES);
    const missing = collectServerText("features/attributes/csv.ts").filter(({ text }) => !hasServerText(table, text));
    expect(missing).toEqual([]);
  });
});
