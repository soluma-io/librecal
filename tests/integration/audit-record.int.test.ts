import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvent } from "@/db/schema";
import { actorLabel, recordAudit } from "@/features/audit/server/record";
import { clearAuditLog, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);
beforeEach(() => clearAuditLog(db));

describe("audit log storage (ADM-010)", () => {
  it("appends an event with its actor snapshot, target and data", async () => {
    await recordAudit(db, {
      action: "user.role_changed",
      actor: { id: "ada", label: actorLabel({ name: "Ada", email: "ada@example.com" }) },
      target: { type: "user", id: "grace", label: "grace@example.com" },
      data: { from: "user", to: "admin" },
      ip: "203.0.113.9",
      at: new Date("2026-12-07T10:00:00Z"),
    });
    const rows = await db.select().from(auditEvent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "user.role_changed",
      actorId: "ada",
      actorLabel: "Ada <ada@example.com>",
      targetType: "user",
      targetId: "grace",
      data: { from: "user", to: "admin" },
      ip: "203.0.113.9",
    });
    expect(rows[0].at.toISOString()).toBe("2026-12-07T10:00:00.000Z");
  });

  it("refuses updates, deletes and truncates", async () => {
    await recordAudit(db, { action: "auth.sign_in", actor: { id: "ada" } });
    await expect(db.update(auditEvent).set({ action: "auth.sign_out" }).where(eq(auditEvent.actorId, "ada"))).rejects.toThrow();
    await expect(db.delete(auditEvent)).rejects.toThrow();
    await expect(db.execute(sql`TRUNCATE "audit_event"`)).rejects.toThrow();
    expect(await db.$count(auditEvent)).toBe(1);
  });
});
