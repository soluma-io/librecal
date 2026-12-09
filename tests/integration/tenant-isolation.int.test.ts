import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db/client";
import { booking, eventType, organization, team, user } from "@/db/schema";
import type { DbOrTx } from "@/db/client";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { findPublicHost } from "@/features/event-types/server/service";
import { findBookingByUid } from "@/features/bookings/server/service";
import { findPublicTeam } from "@/features/teams/server/event-types";
import { resetDatabase, testDatabase } from "./helpers";

/**
 * Many organizations in one database: row-level security scopes every query on a tenant table to
 * the organization of the current request, so code that forgets a `where organization_id = …`
 * still can't read, change or point at another organization's rows.
 *
 * The owner connection (`testDatabase`) seeds both organizations, as migrations and system jobs
 * would. The app connection logs in as a role that does not own the tables and is not a
 * superuser, which is what row-level security applies to.
 */

const APP_ROLE = "meetpad_app_test";
const APP_PASSWORD = "meetpad_app_test";

const ORG_A = "org_a";
const ORG_B = "org_b";

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

async function createAppRole(db: Database) {
  await db.execute(
    sql.raw(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
      CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
    END IF;
  END $$`),
  );
  await db.execute(sql.raw(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`));
  await db.execute(sql.raw(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`));
}

function appUrl(ownerUrl: string): string {
  const url = new URL(ownerUrl);
  url.username = APP_ROLE;
  url.password = APP_PASSWORD;
  return url.toString();
}

/** One verified host with an event type and a booking, all in `org`. */
/** The PostgreSQL error behind a refused query, so a test fails if the refusal has another cause. */
async function pgError(query: Promise<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await query;
  } catch (err) {
    const cause =
      (err as { cause?: { code?: string; constraint?: string } }).cause ??
      (err as { code?: string; constraint?: string });
    return { code: cause.code, constraint: cause.constraint };
  }
  throw new Error("the query was not refused");
}

const RLS_REFUSED = "42501";
const FK_REFUSED = "23503";

function bookingRow(id: string, eventTypeId: string, organizerId: string) {
  const start = new Date("2027-01-05T10:00:00Z");
  return {
    id,
    uid: `${id}_uid`,
    manageTokenHash: "x",
    icalUid: `${id}@test`,
    eventTypeId,
    organizerId,
    status: "accepted" as const,
    title: "Booked",
    startAt: start,
    endAt: new Date(start.getTime() + 30 * 60_000),
    timeZone: "UTC",
  };
}

async function insertBooking(db: DbOrTx, row: ReturnType<typeof bookingRow>) {
  await db.insert(booking).values(row);
}

async function seedOrganization(db: Database, org: string, username: string) {
  await db.insert(organization).values({ id: org, name: org.toUpperCase(), slug: org });
  const hostId = `${org}_host`;
  await db
    .insert(user)
    .values({
      id: hostId,
      organizationId: org,
      name: `Host ${org}`,
      email: `host@${org}.test`,
      username,
      emailVerified: true,
    });
  await db.insert(team).values({ id: `${org}_team`, organizationId: org, name: `Sales ${org}`, slug: "sales" });
  const etId = `${org}_et`;
  await db
    .insert(eventType)
    .values({ id: etId, organizationId: org, ownerUserId: hostId, title: "Intro", slug: "intro", durationMinutes: 30 });
  const start = new Date("2027-01-04T10:00:00Z");
  await db.insert(booking).values({
    id: `${org}_bk`,
    organizationId: org,
    uid: `${org}_uid`,
    manageTokenHash: "x",
    icalUid: `${org}@test`,
    eventTypeId: etId,
    organizerId: hostId,
    status: "accepted",
    title: "Intro",
    startAt: start,
    endAt: new Date(start.getTime() + 30 * 60_000),
    timeZone: "UTC",
  });
}

beforeAll(async () => {
  owner = testDatabase();
  await createAppRole(owner.db);
  app = createTenantDatabase(appUrl(owner.url), 2);
});

/** The organization every row of a single-organization server belongs to (created by the migration). */
async function restoreDefaultOrganization(db: Database) {
  await db.execute(
    sql`INSERT INTO "organization" (id, name, slug) VALUES ('default', 'Default', 'default') ON CONFLICT DO NOTHING`,
  );
}

afterAll(async () => {
  await resetDatabase(owner.db);
  await owner.db.execute(sql`TRUNCATE "organization" CASCADE`);
  await restoreDefaultOrganization(owner.db);
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  await resetDatabase(owner.db);
  await owner.db.execute(sql`TRUNCATE "organization" CASCADE`);
  await restoreDefaultOrganization(owner.db);
  // Both organizations use the same username and team slug: they are unique per organization.
  await seedOrganization(owner.db, ORG_A, "maya");
  await seedOrganization(owner.db, ORG_B, "maya");
});

describe("tenant isolation (row-level security)", () => {
  it("scopes a query with no organization filter to the current organization", async () => {
    const rows = await runAsTenant(ORG_A, () =>
      app.db.select({ id: booking.id, org: booking.organizationId }).from(booking),
    );
    expect(rows).toEqual([{ id: `${ORG_A}_bk`, org: ORG_A }]);

    const users = await runAsTenant(ORG_B, () => app.db.select({ id: user.id }).from(user));
    expect(users).toEqual([{ id: `${ORG_B}_host` }]);
  });

  it("runs today's services unchanged and they see only their organization", async () => {
    const host = await runAsTenant(ORG_A, () => findPublicHost(app.db, "maya"));
    expect(host?.id).toBe(`${ORG_A}_host`);

    const teamB = await runAsTenant(ORG_B, () => findPublicTeam(app.db, "sales"));
    expect(teamB?.id).toBe(`${ORG_B}_team`);

    // Another organization's booking uid, even when known, is not found.
    expect(await runAsTenant(ORG_A, () => findBookingByUid(app.db, `${ORG_B}_uid`))).toBeNull();
    expect((await runAsTenant(ORG_A, () => findBookingByUid(app.db, `${ORG_A}_uid`)))?.booking.id).toBe(`${ORG_A}_bk`);
  });

  it("sees nothing when no organization is set (fails closed)", async () => {
    expect(await app.db.select().from(booking)).toEqual([]);
    expect(await app.db.select().from(user)).toEqual([]);
    expect(await findPublicHost(app.db, "maya")).toBeNull();
  });

  it("can't change or delete another organization's rows", async () => {
    await runAsTenant(ORG_A, async () => {
      await app.db
        .update(booking)
        .set({ title: "hijacked" })
        .where(eq(booking.id, `${ORG_B}_bk`));
      await app.db.delete(user).where(eq(user.id, `${ORG_B}_host`));
    });
    const [b] = await owner.db
      .select({ title: booking.title })
      .from(booking)
      .where(eq(booking.id, `${ORG_B}_bk`));
    expect(b.title).toBe("Intro");
    expect(
      await owner.db
        .select()
        .from(user)
        .where(eq(user.id, `${ORG_B}_host`)),
    ).toHaveLength(1);
  });

  it("fills the organization on insert and refuses a row for another organization", async () => {
    await runAsTenant(ORG_A, () =>
      app.db.insert(user).values({ id: "new_a", name: "New", email: "new@a.test", username: "new" }),
    );
    const [created] = await owner.db.select({ org: user.organizationId }).from(user).where(eq(user.id, "new_a"));
    expect(created.org).toBe(ORG_A);

    const sneak = await pgError(
      runAsTenant(ORG_A, () =>
        app.db
          .insert(user)
          .values({ id: "sneak", organizationId: ORG_B, name: "Sneak", email: "sneak@b.test", username: "sneak" }),
      ),
    );
    expect(sneak.code).toBe(RLS_REFUSED);
    // With no organization set, an insert has nowhere to go.
    const orphan = await pgError(
      app.db.insert(user).values({ id: "orphan", name: "Orphan", email: "o@x.test", username: "orphan" }),
    );
    expect(orphan.code).toBe(RLS_REFUSED);
  });

  it("can't point a row at another organization's row, even by a known id", async () => {
    // Foreign key checks don't see row-level security, so the composite key does this job.
    // A booking in its own organization goes in (the control) ...
    await runAsTenant(ORG_A, () => insertBooking(app.db, bookingRow("own", `${ORG_A}_et`, `${ORG_A}_host`)));
    expect(await owner.db.select({ org: booking.organizationId }).from(booking).where(eq(booking.id, "own"))).toEqual([
      { org: ORG_A },
    ]);

    // ... one on another organization's event type does not.
    const cross = await pgError(
      runAsTenant(ORG_A, () => insertBooking(app.db, bookingRow("cross", `${ORG_B}_et`, `${ORG_A}_host`))),
    );
    expect(cross).toEqual({ code: FK_REFUSED, constraint: "booking_event_type_organization_fk" });

    // Nor a managed copy of another organization's team template.
    const copy = await pgError(
      runAsTenant(ORG_A, () =>
        app.db
          .insert(eventType)
          .values({
            id: "copy",
            ownerUserId: `${ORG_A}_host`,
            parentId: `${ORG_B}_et`,
            title: "Copy",
            slug: "copy",
            durationMinutes: 30,
          }),
      ),
    );
    expect(copy).toEqual({ code: FK_REFUSED, constraint: "event_type_parent_organization_fk" });
  });

  it("sees and changes only its own organization row, which every tenant table cascades from", async () => {
    expect(await runAsTenant(ORG_A, () => app.db.select({ id: organization.id }).from(organization))).toEqual([
      { id: ORG_A },
    ]);
    // Deleting the organization row would cascade past row-level security; for another organization it finds nothing.
    await runAsTenant(ORG_A, () => app.db.delete(organization).where(eq(organization.id, ORG_B)));
    expect(await owner.db.select({ id: booking.id }).from(booking).where(eq(booking.organizationId, ORG_B))).toEqual([
      { id: `${ORG_B}_bk` },
    ]);
  });

  it("does not carry one request's organization into the next use of a pooled connection", async () => {
    // Two connections in the pool: use both for org A, then ask with no organization.
    await runAsTenant(ORG_A, () => Promise.all([app.db.select().from(booking), app.db.select().from(user)]));
    const after = await Promise.all([app.db.select().from(booking), app.db.select().from(user)]);
    expect(after).toEqual([[], []]);

    // Interleaved requests for two organizations each see their own rows.
    const [a, b] = await Promise.all([
      runAsTenant(ORG_A, () => app.db.transaction((tx) => tx.select({ id: booking.id }).from(booking))),
      runAsTenant(ORG_B, () => app.db.select({ id: booking.id }).from(booking)),
    ]);
    expect(a).toEqual([{ id: `${ORG_A}_bk` }]);
    expect(b).toEqual([{ id: `${ORG_B}_bk` }]);
  });

  it("keeps an existing single-organization server working on the owner connection", async () => {
    // Rows written without an organization by the owner (today's server, migrations) land in the default one.
    await owner.db
      .insert(user)
      .values({ id: "legacy", name: "Legacy", email: "legacy@x.test", username: "legacy-" + randomUUID().slice(0, 6) });
    const [row] = await owner.db.select({ org: user.organizationId }).from(user).where(eq(user.id, "legacy"));
    expect(row.org).toBe("default");
  });
});
