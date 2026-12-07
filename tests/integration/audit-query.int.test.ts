import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { user } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { AUDIT_PAGE_SIZE, auditPeople, listAuditEvents, loadAuditLog } from "@/features/audit/server/query";
import { clearAuditLog, resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const at = (iso: string) => new Date(iso);
const ada = { id: "ada", label: "Ada Admin <ada@example.com>" };
const bob = { id: "bob", label: "Bob <bob@example.com>" };

beforeEach(async () => {
  await clearAuditLog(db);
  await resetDatabase(db);
  await db.insert(user).values([
    { id: "ada", name: "Ada Admin", email: "ada@example.com", role: "admin" },
    { id: "bob", name: "Bob", email: "bob@example.com" },
  ]);
  await recordAudit(db, { action: "auth.sign_in", actor: ada, data: { method: "password" }, ip: "203.0.113.1", at: at("2026-12-01T08:00:00Z") });
  await recordAudit(db, { action: "auth.sign_in", actor: bob, data: { method: "email_link" }, at: at("2026-12-02T08:00:00Z") });
  await recordAudit(db, { action: "user.role_changed", actor: ada, target: { type: "user", id: "bob", label: "bob@example.com" }, at: at("2026-12-03T08:00:00Z") });
  await recordAudit(db, { action: "team.created", actor: ada, target: { type: "team", id: "t1", label: "Sales" }, at: at("2026-12-06T23:30:00Z") });
  await recordAudit(db, { action: "auth.sign_in_failed", actor: null, target: { type: "email", id: "eve@example.com", label: "eve@example.com" }, at: at("2026-12-07T09:00:00Z") });
});

const actions = (rows: { action: string }[]) => rows.map((r) => r.action);

describe("listAuditEvents (ADM-010)", () => {
  it("lists newest first", async () => {
    const { events, next } = await listAuditEvents(db, {}, "UTC");
    expect(actions(events)).toEqual(["auth.sign_in_failed", "team.created", "user.role_changed", "auth.sign_in", "auth.sign_in"]);
    expect(events[0]).toMatchObject({ targetLabel: "eve@example.com", actorId: null });
    expect(next).toBeNull();
  });

  it("filters by an exact action and by a category", async () => {
    expect(actions((await listAuditEvents(db, { action: "auth.sign_in" }, "UTC")).events)).toEqual(["auth.sign_in", "auth.sign_in"]);
    expect(actions((await listAuditEvents(db, { category: "auth" }, "UTC")).events)).toEqual(["auth.sign_in_failed", "auth.sign_in", "auth.sign_in"]);
  });

  it("filters by actor and by target", async () => {
    expect((await listAuditEvents(db, { actor: "bob" }, "UTC")).events.map((e) => e.actorLabel)).toEqual([bob.label]);
    expect(actions((await listAuditEvents(db, { targetType: "user", targetId: "bob" }, "UTC")).events)).toEqual(["user.role_changed"]);
    expect(actions((await listAuditEvents(db, { targetType: "team" }, "UTC")).events)).toEqual(["team.created"]);
  });

  it("filters by local dates in the viewer's zone", async () => {
    // 2026-12-06T23:30Z is already 7 December in Berlin.
    expect(actions((await listAuditEvents(db, { from: "2026-12-07", to: "2026-12-07" }, "Europe/Berlin")).events)).toEqual(["auth.sign_in_failed", "team.created"]);
    expect(actions((await listAuditEvents(db, { from: "2026-12-07", to: "2026-12-07" }, "UTC")).events)).toEqual(["auth.sign_in_failed"]);
    expect(actions((await listAuditEvents(db, { to: "2026-12-01" }, "UTC")).events)).toEqual(["auth.sign_in"]);
  });

  it("searches the actor and target labels, case-insensitively and with wildcards taken literally", async () => {
    expect(actions((await listAuditEvents(db, { q: "SALES" }, "UTC")).events)).toEqual(["team.created"]);
    expect((await listAuditEvents(db, { q: "bob@" }, "UTC")).events).toHaveLength(2);
    expect((await listAuditEvents(db, { q: "%" }, "UTC")).events).toHaveLength(0);
  });

  it("pages by (time, id) without gaps or repeats, even for events in the same microsecond", async () => {
    await clearAuditLog(db);
    const same = at("2026-12-07T10:00:00Z");
    for (let i = 0; i < AUDIT_PAGE_SIZE + 5; i++) await recordAudit(db, { action: "auth.sign_in", actor: ada, at: i % 2 ? same : at(`2026-12-0${(i % 7) + 1}T00:00:00Z`) });
    const first = await listAuditEvents(db, {}, "UTC");
    expect(first.events).toHaveLength(AUDIT_PAGE_SIZE);
    expect(first.next).not.toBeNull();
    const second = await listAuditEvents(db, { cursor: first.next! }, "UTC");
    expect(second.events).toHaveLength(5);
    expect(second.next).toBeNull();
    const ids = [...first.events, ...second.events].map((e) => e.id);
    expect(new Set(ids).size).toBe(AUDIT_PAGE_SIZE + 5);
  });

  it("ignores a forged cursor", async () => {
    expect((await listAuditEvents(db, { cursor: "garbage" }, "UTC")).events).toHaveLength(5);
  });
});

describe("loadAuditLog authorization (ADM-010)", () => {
  it("lets an admin read the log", async () => {
    const result = await loadAuditLog(db, { id: "ada", role: "admin" }, {}, "UTC");
    expect(result.ok && result.events).toHaveLength(5);
  });

  it("refuses everyone else", async () => {
    expect(await loadAuditLog(db, { id: "bob", role: "user" }, {}, "UTC")).toEqual({ ok: false, reason: "FORBIDDEN" });
  });
});

describe("auditPeople", () => {
  it("lists the accounts to filter by, by name", async () => {
    expect(await auditPeople(db)).toEqual([
      { id: "ada", label: "Ada Admin <ada@example.com>" },
      { id: "bob", label: "Bob <bob@example.com>" },
    ]);
  });
});
