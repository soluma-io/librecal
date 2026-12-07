import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { attributeOption, membership, memberAttribute } from "@/db/schema";
import {
  deleteAttribute,
  exportAttributesCsv,
  importAttributesCsv,
  listAttributes,
  listMemberAttributes,
  loadCatalog,
  loadMemberAttributes,
  saveAttribute,
  setMemberAttributes,
} from "@/features/attributes/server/service";
import { attributeInputSchema } from "@/features/attributes/schemas";
import { testDatabase } from "./helpers";
import { code, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const input = (v: Parameters<typeof attributeInputSchema.parse>[0]) => attributeInputSchema.parse(v);
const regionInput = input({ name: "Region", slug: "region", type: "multi_select", options: [{ value: "EMEA" }, { value: "APAC" }] });
const languageInput = input({ name: "Language", slug: "language", type: "single_select", options: [{ value: "English" }, { value: "German" }] });
const opt = (attributeId: string | undefined, optionId: string | undefined, weight: number | null = null) => ({ attributeId: attributeId as string, optionId: optionId as string, value: null, weight });

let teamId: string;
let regionId: string;
let languageId: string;

const view = async (id: string) => (await listAttributes(db, who("bob"), teamId)).find((a) => a.id === id)!;
const optionId = async (id: string, value: string) => (await view(id)).options.find((o) => o.value.toLowerCase() === value.toLowerCase())?.id;

beforeEach(async () => {
  teamId = await managedWorld(db);
  regionId = await saveAttribute(db, who("bob"), teamId, null, regionInput);
  languageId = await saveAttribute(db, who("bob"), teamId, null, languageInput);
});

describe("member attributes (TEAM-022)", () => {
  it("lets admins in and keeps members and strangers out of every function", async () => {
    const calls = (actor: string) => [
      () => listAttributes(db, who(actor), teamId),
      () => saveAttribute(db, who(actor), teamId, null, input({ name: "X", slug: "x", type: "text" })),
      () => deleteAttribute(db, who(actor), teamId, regionId),
      () => setMemberAttributes(db, who(actor), teamId, "dee", []),
      () => listMemberAttributes(db, who(actor), teamId),
      () => exportAttributesCsv(db, who(actor), teamId),
      () => importAttributesCsv(db, who(actor), teamId, "email\n"),
    ];
    for (const p of calls("cy")) expect(await code(p())).toBe("FORBIDDEN");
    for (const p of calls("eve")) expect(await code(p())).toBe("NOT_FOUND");
    expect((await listAttributes(db, who("bob"), teamId)).map((a) => a.slug)).toEqual(["region", "language"]);
  });

  it("refuses a second option on a single select and keeps two on a multi select, with the weight", async () => {
    const [english, german] = [await optionId(languageId, "English"), await optionId(languageId, "German")];
    expect(
      await code(
        setMemberAttributes(db, who("bob"), teamId, "dee", [opt(languageId, english), opt(languageId, german)]),
      ),
    ).toBe("INVALID");
    const [emea, apac] = [await optionId(regionId, "EMEA"), await optionId(regionId, "APAC")];
    await setMemberAttributes(db, who("bob"), teamId, "dee", [opt(regionId, emea, 200), opt(regionId, apac)]);
    const loaded = (await loadMemberAttributes(db, teamId, ["dee"])).get("dee")?.get(regionId);
    expect(loaded?.optionIds.sort()).toEqual([apac, emea].sort());
    expect(loaded?.weights.get(emea as string)).toBe(200);
    expect(loaded?.weights.get(apac as string)).toBeNull();
    expect((await loadCatalog(db, teamId)).get(regionId)?.type).toBe("multi_select");
  });

  it("refuses values that do not fit the attribute, and a non-member", async () => {
    const textId = await saveAttribute(db, who("bob"), teamId, null, input({ name: "Bio", slug: "bio", type: "text" }));
    const numId = await saveAttribute(
      db,
      who("bob"),
      teamId,
      null,
      input({ name: "Score", slug: "score", type: "number" }),
    );
    const emea = await optionId(regionId, "EMEA");
    const set = (values: Parameters<typeof setMemberAttributes>[4]) =>
      code(setMemberAttributes(db, who("bob"), teamId, "dee", values));
    expect(await set([opt(languageId, emea)])).toBe("INVALID");
    expect(await set([{ attributeId: regionId, optionId: null, value: "EMEA", weight: null }])).toBe("INVALID");
    expect(await set([opt(textId, emea)])).toBe("INVALID");
    expect(await set([{ attributeId: numId, optionId: null, value: "five", weight: null }])).toBe("INVALID");
    expect(await set([{ attributeId: numId, optionId: null, value: "5", weight: null }])).toBe("OK");
    expect(await code(setMemberAttributes(db, who("bob"), teamId, "eve", []))).toBe("MEMBER_NOT_FOUND");
  });

  it("keeps a member's value when an option is renamed and drops it when the option is deleted", async () => {
    const [emea, apac] = [await optionId(regionId, "EMEA"), await optionId(regionId, "APAC")];
    await setMemberAttributes(db, who("bob"), teamId, "dee", [opt(regionId, emea), opt(regionId, apac)]);
    await saveAttribute(
      db,
      who("bob"),
      teamId,
      regionId,
      input({
        ...regionInput,
        options: [
          { id: emea, value: "Europe" },
          { id: apac, value: "APAC" },
        ],
      }),
    );
    expect((await view(regionId)).options.map((o) => o.value)).toEqual(["Europe", "APAC"]);
    expect((await loadMemberAttributes(db, teamId, ["dee"])).get("dee")?.get(regionId)?.optionIds).toHaveLength(2);
    await saveAttribute(
      db,
      who("bob"),
      teamId,
      regionId,
      input({ ...regionInput, options: [{ id: emea, value: "Europe" }] }),
    );
    expect((await loadMemberAttributes(db, teamId, ["dee"])).get("dee")?.get(regionId)?.optionIds).toEqual([emea]);
    expect(await db.select().from(attributeOption).where(eq(attributeOption.id, apac as string))).toEqual([]);
  });

  it("keeps values when options are resaved by value only", async () => {
    const emea = await optionId(regionId, "EMEA");
    await setMemberAttributes(db, who("bob"), teamId, "dee", [opt(regionId, emea, 200)]);
    await saveAttribute(
      db,
      who("bob"),
      teamId,
      regionId,
      input({ ...regionInput, options: [{ value: "emea" }, { value: "APAC" }] }),
    );
    const after = (await loadMemberAttributes(db, teamId, ["dee"])).get("dee")?.get(regionId);
    expect(after?.optionIds).toEqual([emea]);
    expect(after?.weights.get(emea as string)).toBe(200);
    expect((await view(regionId)).options.map((o) => o.value)).toEqual(["emea", "APAC"]);
  });

  it("refuses a type change while members hold values, and a taken slug", async () => {
    await setMemberAttributes(db, who("bob"), teamId, "dee", [opt(regionId, await optionId(regionId, "EMEA"))]);
    expect(
      await code(saveAttribute(db, who("bob"), teamId, regionId, input({ ...regionInput, type: "single_select" }))),
    ).toBe("TYPE_IN_USE");
    expect(await code(saveAttribute(db, who("bob"), teamId, null, input({ ...regionInput, name: "Again" })))).toBe(
      "SLUG_TAKEN",
    );
  });

  it("imports rows by email and reports the one that is not a member", async () => {
    const csv = ["email,region,language", "cy@example.com,EMEA*200|APAC,English", "stranger@example.com,EMEA,", "DEE@example.com,APAC,German"].join("\n");
    const result = await importAttributesCsv(db, who("bob"), teamId, csv);
    expect(result.updated).toBe(2);
    expect(result.failed).toEqual([{ line: 3, message: "Not a member of this team" }]);
    const cy = (await loadMemberAttributes(db, teamId, ["cy"])).get("cy");
    expect(cy?.get(regionId)?.optionIds).toHaveLength(2);
    expect(cy?.get(regionId)?.weights.get((await optionId(regionId, "EMEA")) as string)).toBe(200);
    // an absent column leaves values alone; an empty cell clears
    await importAttributesCsv(db, who("bob"), teamId, "email,language\ncy@example.com,\n");
    const after = (await loadMemberAttributes(db, teamId, ["cy"])).get("cy");
    expect(after?.get(languageId)).toBeUndefined();
    expect(after?.get(regionId)?.optionIds).toHaveLength(2);
  });

  it("exports every member with their values", async () => {
    await importAttributesCsv(db, who("bob"), teamId, "email,region\ndee@example.com,EMEA*200|APAC\n");
    const { filename, csv } = await exportAttributesCsv(db, who("bob"), teamId);
    expect(filename).toBe("attributes-acme.csv");
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("email,region,language");
    expect(lines).toHaveLength(5);
    for (const email of ["ada", "bob", "cy", "dee"]) expect(csv).toContain(`${email}@example.com`);
    expect(lines.find((l) => l.startsWith("dee@"))).toBe("dee@example.com,EMEA*200|APAC,");
  });

  it("deletes a member's values with their membership", async () => {
    await setMemberAttributes(db, who("bob"), teamId, "dee", [opt(regionId, await optionId(regionId, "EMEA"))]);
    await db.delete(membership).where(eq(membership.userId, "dee"));
    expect(await db.select().from(memberAttribute).where(eq(memberAttribute.userId, "dee"))).toEqual([]);
  });
});
