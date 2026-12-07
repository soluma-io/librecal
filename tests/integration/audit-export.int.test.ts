import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { user } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { clearAuditLog, resetDatabase, testDatabase } from "./helpers";

/** ADM-010: the CSV download of the filtered audit log, for admins only. */

const { db, close } = testDatabase();
afterAll(close);

const viewer = vi.hoisted(() => ({ current: { id: "ada", role: "admin" } as { id: string; role: string } }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => viewer.current }));

const route = await import("@/app/api/admin/audit-log/route");

beforeEach(async () => {
  await clearAuditLog(db);
  await resetDatabase(db);
  await db.insert(user).values([
    { id: "ada", name: "Ada", email: "ada@example.com", role: "admin", timeZone: "Europe/Berlin" },
    { id: "bob", name: "Bob", email: "bob@example.com" },
  ]);
  await recordAudit(db, { action: "auth.sign_in", actor: { id: "ada", label: "Ada <ada@example.com>" }, data: { method: "password" }, ip: "203.0.113.1", at: new Date("2026-12-01T08:00:00Z") });
  await recordAudit(db, {
    action: "team.created",
    actor: { id: "ada", label: "Ada <ada@example.com>" },
    target: { type: "team", id: "t1", label: "=HYPERLINK(\"x\")" },
    at: new Date("2026-12-02T08:00:00Z"),
  });
  viewer.current = { id: "ada", role: "admin" };
});

const get = (query = "") => route.GET(new Request(`https://cal.test/api/admin/audit-log${query}`));

describe("audit log CSV export (ADM-010)", () => {
  it("downloads the filtered events, newest first, with formulas neutralized", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("audit-log");
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines[0]).toBe("at,action,actor_id,actor_label,impersonator_id,target_type,target_id,target_label,ip,user_agent,data");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("team.created");
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[2]).toContain("2026-12-01T08:00:00.000Z,auth.sign_in,ada");
    expect(lines[2]).toContain("203.0.113.1");
  });

  it("applies the viewer's filters", async () => {
    const lines = (await (await get("?action=auth.*")).text()).trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("auth.sign_in");
  });

  it("refuses anyone who is not an admin", async () => {
    viewer.current = { id: "bob", role: "user" };
    const res = await get();
    expect(res.status).toBe(403);
  });
});
