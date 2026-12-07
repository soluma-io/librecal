import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvent, blocklistEntry, user } from "@/db/schema";
import { findBlockedEmail, recordBlocked } from "@/features/blocklist/server/check";
import { addBlocklistEntries, listBlocklist, removeBlocklistEntry } from "@/features/blocklist/server/service";
import { clearAuditLog, resetDatabase, testDatabase } from "./helpers";

/** The server-wide blocklist of emails and domains (ADM-015): its admin service and its lookup. */

const { db, close } = testDatabase();
afterAll(close);

const NOW = Date.parse("2026-12-07T10:00:00Z");
const HOUR = 60 * 60_000;
const meta = { ip: "203.0.113.9", userAgent: "test", now: NOW };

beforeEach(async () => {
  await resetDatabase(db);
  await clearAuditLog(db);
  await db.insert(user).values([
    { id: "ada", name: "Ada Admin", email: "ada@example.com", role: "admin" },
    { id: "gus", name: "Gus Member", email: "gus@example.com" },
    { id: "old", name: "Old Admin", email: "old@example.com", role: "admin", disabledAt: new Date(NOW - HOUR) },
  ]);
});

const audit = (action: string) => db.select().from(auditEvent).where(eq(auditEvent.action, action));

describe("addBlocklistEntries (ADM-015)", () => {
  it("adds normalised entries with the reason and who added them, one audit event each", async () => {
    const result = await addBlocklistEntries(db, "ada", { kind: "domain", values: ["@Spam.example", "*.junk.test", "spam.example"], reason: " Spam wave " }, meta);
    expect(result).toMatchObject({ ok: true });
    const rows = await db.select().from(blocklistEntry);
    expect(rows.map((r) => r.value).toSorted()).toEqual(["junk.test", "spam.example"]);
    expect(rows.every((r) => r.kind === "domain" && r.reason === "Spam wave" && r.createdBy === "ada")).toBe(true);
    const events = await audit("blocklist.added");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ actorId: "ada", actorLabel: "Ada Admin <ada@example.com>", targetType: "blocklist", ip: "203.0.113.9" });
    expect(events.map((e) => e.targetLabel).toSorted()).toEqual(["junk.test", "spam.example"]);
    expect(events[0].data).toMatchObject({ kind: "domain", reason: "Spam wave" });
  });

  it("refuses invalid values and adds none of the batch", async () => {
    const result = await addBlocklistEntries(db, "ada", { kind: "email", values: ["ok@example.org", "not-an-address"], reason: null }, meta);
    expect(result).toEqual({ ok: false, reason: "INVALID", values: ["not-an-address"] });
    expect(await db.$count(blocklistEntry)).toBe(0);
    expect(await audit("blocklist.added")).toHaveLength(0);
  });

  it("refuses a duplicate with the values already listed, and adds nothing", async () => {
    await addBlocklistEntries(db, "ada", { kind: "email", values: ["Spam@Example.org"], reason: null }, meta);
    const result = await addBlocklistEntries(db, "ada", { kind: "email", values: ["new@example.org", "spam@example.org"], reason: null }, meta);
    expect(result).toEqual({ ok: false, reason: "DUPLICATE", values: ["spam@example.org"] });
    expect(await db.$count(blocklistEntry)).toBe(1);
    expect(await audit("blocklist.added")).toHaveLength(1);
  });

  it("refuses an empty batch", async () => {
    expect(await addBlocklistEntries(db, "ada", { kind: "domain", values: [], reason: null }, meta)).toEqual({ ok: false, reason: "EMPTY" });
  });

  it("is refused to a member and to a disabled admin", async () => {
    for (const actor of ["gus", "old", "nobody"]) {
      expect(await addBlocklistEntries(db, actor, { kind: "domain", values: ["spam.example"], reason: null }, meta)).toEqual({ ok: false, reason: "FORBIDDEN" });
    }
    expect(await db.$count(blocklistEntry)).toBe(0);
    expect(await audit("blocklist.added")).toHaveLength(0);
  });
});

describe("removeBlocklistEntry (ADM-015)", () => {
  async function added(value: string) {
    const result = await addBlocklistEntries(db, "ada", { kind: "domain", values: [value], reason: "spam" }, meta);
    if (!result.ok) throw new Error(result.reason);
    return result.added[0].id;
  }

  it("removes an entry and records what it was", async () => {
    const id = await added("spam.example");
    expect(await removeBlocklistEntry(db, "ada", id, meta)).toEqual({ ok: true });
    expect(await db.$count(blocklistEntry)).toBe(0);
    const [event] = await audit("blocklist.removed");
    expect(event).toMatchObject({ actorId: "ada", targetType: "blocklist", targetId: id, targetLabel: "spam.example", data: { kind: "domain", value: "spam.example", reason: "spam" } });
  });

  it("says when the entry is gone", async () => {
    expect(await removeBlocklistEntry(db, "ada", "missing", meta)).toEqual({ ok: false, reason: "NOT_FOUND" });
  });

  it("is refused to a member", async () => {
    const id = await added("spam.example");
    expect(await removeBlocklistEntry(db, "gus", id, meta)).toEqual({ ok: false, reason: "FORBIDDEN" });
    expect(await db.$count(blocklistEntry)).toBe(1);
    expect(await audit("blocklist.removed")).toHaveLength(0);
  });
});

describe("listBlocklist (ADM-015)", () => {
  it("lists newest first with who added each, and searches value and reason", async () => {
    await addBlocklistEntries(db, "ada", { kind: "domain", values: ["spam.example"], reason: "Spam wave" }, { ...meta, now: NOW - HOUR });
    await addBlocklistEntries(db, "ada", { kind: "email", values: ["troll@example.org"], reason: "Abuse 100%" }, meta);
    const all = await listBlocklist(db, {});
    expect(all.total).toBe(2);
    expect(all.rows.map((r) => r.value)).toEqual(["troll@example.org", "spam.example"]);
    expect(all.rows[0]).toMatchObject({ kind: "email", reason: "Abuse 100%", addedBy: { name: "Ada Admin", email: "ada@example.com" } });
    expect((await listBlocklist(db, { query: "WAVE" })).rows.map((r) => r.value)).toEqual(["spam.example"]);
    expect((await listBlocklist(db, { query: "troll" })).rows.map((r) => r.value)).toEqual(["troll@example.org"]);
    expect((await listBlocklist(db, { query: "100%" })).total).toBe(1);
    expect((await listBlocklist(db, { query: "_" })).total).toBe(0);
  });

  it("keeps the entry when the admin who added it is deleted", async () => {
    await addBlocklistEntries(db, "ada", { kind: "domain", values: ["spam.example"], reason: null }, meta);
    await db.delete(user).where(eq(user.id, "ada"));
    expect((await listBlocklist(db, {})).rows[0]).toMatchObject({ value: "spam.example", addedBy: null });
  });
});

describe("findBlockedEmail and recordBlocked (ADM-015)", () => {
  beforeEach(async () => {
    await addBlocklistEntries(db, "ada", { kind: "domain", values: ["spam.example"], reason: null }, meta);
    await addBlocklistEntries(db, "ada", { kind: "email", values: ["troll@example.org"], reason: null }, meta);
  });

  it("finds the entry an address hits, the booker before the guests", async () => {
    expect(await findBlockedEmail(db, [{ email: "a@ok.example", role: "booker" }])).toBeNull();
    const hit = await findBlockedEmail(db, [
      { email: "a@ok.example", role: "booker" },
      { email: "x@mail.spam.example", role: "guest" },
      { email: "Troll@example.org", role: "guest" },
    ]);
    expect(hit).toMatchObject({ entry: { kind: "domain", value: "spam.example" }, email: "x@mail.spam.example", role: "guest" });
    expect(await findBlockedEmail(db, [{ email: "a@notspam.example", role: "booker" }])).toBeNull();
    expect(await findBlockedEmail(db, [])).toBeNull();
  });

  it("records booking.blocked without an actor, once an hour per entry and address", async () => {
    const hit = (await findBlockedEmail(db, [{ email: "troll@example.org", role: "booker" }]))!;
    await recordBlocked(db, hit, { now: NOW, eventTypeId: "et1" });
    await recordBlocked(db, hit, { now: NOW + 10 * 60_000, eventTypeId: "et1" });
    expect(await audit("booking.blocked")).toHaveLength(1);
    const other = (await findBlockedEmail(db, [{ email: "a@spam.example", role: "guest" }]))!;
    await recordBlocked(db, other, { now: NOW + 10 * 60_000 });
    await recordBlocked(db, { ...other, email: "b@spam.example" }, { now: NOW + 10 * 60_000 });
    await recordBlocked(db, hit, { now: NOW + HOUR + 1 });
    const events = await audit("booking.blocked");
    expect(events).toHaveLength(4);
    const [first] = await db.select().from(auditEvent).where(and(eq(auditEvent.action, "booking.blocked"), eq(auditEvent.targetId, hit.entry.id))).orderBy(auditEvent.at);
    expect(first).toMatchObject({ actorId: null, targetType: "blocklist", targetLabel: "troll@example.org", data: { email: "troll@example.org", role: "booker", eventTypeId: "et1" } });
  });
});
