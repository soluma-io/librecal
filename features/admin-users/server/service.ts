import { and, count, desc, eq, gte, ilike, isNotNull, isNull, max, or, type SQL } from "drizzle-orm";
import { assertSeatAvailable } from "@/lib/entitlements";
import type { Database, Tx } from "@/db/client";
import { membership, session, team, user } from "@/db/schema";
import { type AuditInput, recordAudit } from "@/features/audit/server/record";
import { type AuditSource, sourceFields } from "@/features/audit/server/source";
import { ADMIN_ROLE_LOCK } from "@/lib/auth/admin";
import { type AdminActionDecision, type AdminUserAction, checkAdminAction, type UserRole } from "@/lib/auth/policy";

export const USERS_PAGE_SIZE = 50;

export type UserFilter = { query?: string; role?: UserRole; status?: "active" | "disabled"; page?: number };

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  image: string | null;
  role: UserRole;
  emailVerified: boolean;
  disabledAt: Date | null;
  createdAt: Date;
  lastSeenAt: Date | null;
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

function where(filter: UserFilter): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  const query = filter.query?.trim();
  if (query) {
    const pattern = `%${escapeLike(query)}%`;
    conditions.push(or(ilike(user.email, pattern), ilike(user.name, pattern), ilike(user.username, pattern)));
  }
  if (filter.role) conditions.push(eq(user.role, filter.role));
  if (filter.status === "active") conditions.push(isNull(user.disabledAt));
  if (filter.status === "disabled") conditions.push(isNotNull(user.disabledAt));
  return and(...conditions);
}

/** Accounts for the admin user list (ADM-009), newest first, with their latest session activity. */
export async function listUsers(db: Database, filter: UserFilter): Promise<{ rows: AdminUserRow[]; total: number }> {
  const page = Math.max(1, filter.page ?? 1);
  const lastSeen = db
    .select({ userId: session.userId, lastSeenAt: max(session.updatedAt).as("last_seen_at") })
    .from(session)
    // An admin signed in as the member (ADM-016) is not the member being active.
    .where(isNull(session.impersonatedBy))
    .groupBy(session.userId)
    .as("last_seen");
  const condition = where(filter);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        emailVerified: user.emailVerified,
        disabledAt: user.disabledAt,
        createdAt: user.createdAt,
        image: user.image,
        lastSeenAt: lastSeen.lastSeenAt,
      })
      .from(user)
      .leftJoin(lastSeen, eq(lastSeen.userId, user.id))
      .where(condition)
      .orderBy(desc(user.createdAt), user.id)
      .limit(USERS_PAGE_SIZE)
      .offset((page - 1) * USERS_PAGE_SIZE),
    db.select({ total: count() }).from(user).where(condition),
  ]);
  return { rows, total };
}

/** One account's page (ADM-009): what the list shows, plus its picture and two-factor state. */
export type AdminUserDetail = AdminUserRow & { twoFactorEnabled: boolean; impersonationConsent: "none" | "read" | "write" };

export async function getAdminUser(db: Database, id: string): Promise<AdminUserDetail | null> {
  const [[row], [seen]] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        emailVerified: user.emailVerified,
        disabledAt: user.disabledAt,
        createdAt: user.createdAt,
        image: user.image,
        twoFactorEnabled: user.twoFactorEnabled,
        impersonationConsent: user.impersonationConsent,
      })
      .from(user)
      .where(eq(user.id, id)),
    db.select({ lastSeenAt: max(session.updatedAt) }).from(session).where(and(eq(session.userId, id), isNull(session.impersonatedBy))),
  ]);
  return row ? { ...row, lastSeenAt: seen?.lastSeenAt ?? null } : null;
}

/** One team a person is in, for the Teams tab of their page; `isManager` is the membership's manager mark. */
export type AdminUserTeam = { id: string; name: string; isManager: boolean };

/** The teams a person is in, by name, each with whether they manage it. */
export function listUserTeams(db: Database, userId: string): Promise<AdminUserTeam[]> {
  return db
    .select({ id: team.id, name: team.name, isManager: membership.isManager })
    .from(membership)
    .innerJoin(team, eq(team.id, membership.teamId))
    .where(eq(membership.userId, userId))
    .orderBy(team.name, team.id);
}

/** Accounts made since `from`: the sign-ups count on Users > Sign-ups. */
export async function signupsSince(db: Database, from: Date): Promise<number> {
  const [{ total }] = await db.select({ total: count() }).from(user).where(gte(user.createdAt, from));
  return total;
}

export async function userCounts(db: Database): Promise<{ total: number; admins: number; disabled: number }> {
  const [[{ total }], [{ admins }], [{ disabled }]] = await Promise.all([
    db.select({ total: count() }).from(user),
    db.select({ admins: count() }).from(user).where(and(eq(user.role, "admin"), isNull(user.disabledAt))),
    db.select({ disabled: count() }).from(user).where(isNotNull(user.disabledAt)),
  ]);
  return { total, admins, disabled };
}

/** Active accounts that have not set up two-factor sign-in (Users, Security tab). */
export async function countWithoutTwoFactor(db: Database): Promise<number> {
  const [{ value }] = await db.select({ value: count() }).from(user).where(and(eq(user.twoFactorEnabled, false), isNull(user.disabledAt)));
  return value;
}

export type AdminActionResult = AdminActionDecision | { allowed: false; reason: "NOT_FOUND" };

type GuardedTarget = { id: string; email: string; role: UserRole; disabledAt: Date | null };

/** What the audit log says about an allowed action on the target (ADM-010). */
type AuditOf = (target: GuardedTarget) => Pick<AuditInput, "action" | "data">;

/**
 * Checks an admin action under the admin-role lock and, when allowed, applies `apply` and records
 * it in the audit log in the same transaction, so two admins can't concurrently remove each other
 * and leave the instance with none, and no change commits without its record.
 */
async function guarded(
  db: Database,
  actorId: string,
  source: AuditSource,
  targetId: string,
  action: AdminUserAction,
  apply: (tx: Tx) => Promise<unknown>,
  auditOf: AuditOf | null,
): Promise<AdminActionResult> {
  return db.transaction(async (tx) => {
    await tx.execute(ADMIN_ROLE_LOCK);
    const [target] = await tx
      .select({ id: user.id, email: user.email, role: user.role, disabledAt: user.disabledAt })
      .from(user)
      .where(eq(user.id, targetId));
    if (!target) return { allowed: false, reason: "NOT_FOUND" } as const;
    const [{ activeAdminCount }] = await tx
      .select({ activeAdminCount: count() })
      .from(user)
      .where(and(eq(user.role, "admin"), isNull(user.disabledAt)));
    const decision = checkAdminAction({
      actorId,
      target: { id: target.id, role: target.role, disabled: target.disabledAt !== null },
      action,
      activeAdminCount,
    });
    if (!decision.allowed) return decision;
    await apply(tx);
    if (auditOf) await recordAudit(tx, { ...auditOf(target), ...sourceFields(source), target: { type: "user", id: target.id, label: target.email } });
    return decision;
  });
}

// Sessions are dropped whenever access changes, so the new role or status applies at once. That
// includes the sessions this person opened as someone else (ADM-016): an admin who is demoted or
// disabled stops impersonating at once.
const dropSessions = (tx: Tx, userId: string) => tx.delete(session).where(or(eq(session.userId, userId), eq(session.impersonatedBy, userId)));

/** The audit source of an admin action: the action's own, else the bare admin id. */
const sourceOf = (actorId: string, source?: AuditSource): AuditSource => source ?? { actor: { id: actorId } };

export function setUserRole(db: Database, actorId: string, targetId: string, role: UserRole, source?: AuditSource): Promise<AdminActionResult> {
  return guarded(db, actorId, sourceOf(actorId, source), targetId, role === "admin" ? "promote" : "demote", async (tx) => {
    await tx.update(user).set({ role }).where(eq(user.id, targetId));
    await dropSessions(tx, targetId);
  }, (target) => ({ action: "user.role_changed", data: { from: target.role, to: role } }));
}

/** Throws `EntitlementError` when enabling an account the organization's plan has no seat for. */
export function setUserDisabled(
  db: Database,
  actorId: string,
  targetId: string,
  disabled: boolean,
  now = new Date(),
  source?: AuditSource,
): Promise<AdminActionResult> {
  return guarded(db, actorId, sourceOf(actorId, source), targetId, disabled ? "disable" : "enable", async (tx) => {
    if (!disabled) {
      // Enabling takes a seat again: refused when the organization's plan has none free (ADR-0023).
      const [current] = await tx.select({ disabledAt: user.disabledAt }).from(user).where(eq(user.id, targetId));
      if (current?.disabledAt) await assertSeatAvailable(tx);
    }
    await tx.update(user).set({ disabledAt: disabled ? now : null }).where(eq(user.id, targetId));
    if (disabled) await dropSessions(tx, targetId);
  }, () => ({ action: disabled ? "user.disabled" : "user.enabled" }));
}

/**
 * First step of deleting someone else's account: under the lock, takes away admin rights and
 * access, so the account no longer counts as an admin while the (slower) deletion runs. The
 * deletion is recorded once it has happened (`user.deleted`, see the action).
 */
export function prepareUserDeletion(db: Database, actorId: string, targetId: string, now = new Date(), source?: AuditSource): Promise<AdminActionResult> {
  return guarded(db, actorId, sourceOf(actorId, source), targetId, "delete", async (tx) => {
    await tx.update(user).set({ role: "user", disabledAt: now }).where(eq(user.id, targetId));
    await dropSessions(tx, targetId);
  }, null);
}
