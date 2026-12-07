import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { membership, team, user } from "@/db/schema";
import { listUserTeams } from "@/features/admin-users/server/service";
import { resetDatabase, testDatabase } from "./helpers";
import { manager } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

beforeEach(async () => {
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "team" CASCADE`);
  await db.insert(user).values([
    { id: "ada", name: "Ada", email: "ada@example.com", role: "admin" },
    { id: "grace", name: "Grace", email: "grace@example.com" },
    { id: "linus", name: "Linus", email: "linus@example.com" },
  ]);
  await db.insert(team).values([
    { id: "t-sales", name: "Sales", slug: "sales" },
    { id: "t-acme", name: "Acme", slug: "acme" },
    { id: "t-zeta", name: "Zeta", slug: "zeta", isPrivate: true },
    { id: "t-ops", name: "Ops", slug: "ops" },
  ]);
  await db.insert(membership).values([
    { teamId: "t-sales", userId: "grace", role: "member" },
    { teamId: "t-zeta", userId: "grace", role: "member" },
    { teamId: "t-ops", userId: "linus", role: "member" },
  ]);
  await manager(db, "t-acme", "grace");
});

describe("a user's teams (Administration > Users > a user > Teams)", () => {
  it("lists every team the person is in, by name, with the manager mark from the membership", async () => {
    expect(await listUserTeams(db, "grace")).toEqual([
      { id: "t-acme", name: "Acme", isManager: true },
      { id: "t-sales", name: "Sales", isManager: false },
      { id: "t-zeta", name: "Zeta", isManager: false },
    ]);
  });

  it("leaves out the teams they are not in", async () => {
    expect((await listUserTeams(db, "linus")).map((t) => t.id)).toEqual(["t-ops"]);
  });

  it("is empty for someone in no team, an admin included", async () => {
    expect(await listUserTeams(db, "ada")).toEqual([]);
    expect(await listUserTeams(db, "nobody")).toEqual([]);
  });

  it("follows a manager mark the admin takes away", async () => {
    await db.update(membership).set({ isManager: false }).where(and(eq(membership.userId, "grace"), eq(membership.teamId, "t-acme")));
    expect((await listUserTeams(db, "grace")).find((t) => t.id === "t-acme")?.isManager).toBe(false);
  });
});
