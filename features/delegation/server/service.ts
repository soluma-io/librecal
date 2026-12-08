import { asc, eq } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { credential, delegationCredential } from "@/db/schema";
import { actorLabel, type AuditAction, recordAudit } from "@/features/audit/server/record";
import { ensureDestination } from "@/features/calendars/server/connections";
import { DELEGATION_TURNED_OFF, type IntegrationDeps, openDelegationKey } from "@/features/calendars/server/credentials";
import { DelegatedTokenCache, delegatedCredential, type DelegationKey, parseGoogleKeyFile } from "@/lib/integrations/delegation";
import { IntegrationError } from "@/lib/integrations/errors";
import { getProvider } from "@/lib/integrations/registry";
import { newId } from "@/lib/ids";
import {
  addDelegationSchema,
  type AddDelegationInput,
  checkDelegationSchema,
  type DelegationKeyInput,
  type DelegationProviderId,
  updateDelegationSchema,
  type UpdateDelegationInput,
} from "../schemas";
import { delegationPeople, invalidateDelegated, revalidateDelegated } from "./provision";

/**
 * Delegation credentials (INT-020, ADR-0021): admin-only. A delegation's key can read and write
 * every calendar in its domain, so it is sealed at rest (AES-256-GCM, the row id as associated
 * data), never returned to a client (only `clientLabel` is shown), and every change is in the
 * audit log, in the same transaction.
 */

export type DelegationErrorCode = "FORBIDDEN" | "NOT_FOUND" | "DUPLICATE" | "INVALID_KEY" | "WRONG_PROVIDER" | "WRONG_DOMAIN";

export class DelegationError extends Error {
  constructor(
    public readonly code: DelegationErrorCode,
    /** Readable reason, for INVALID_KEY. */
    public readonly reason?: string,
  ) {
    super(code);
    this.name = "DelegationError";
  }
}

export type DelegationActor = {
  id: string;
  role: string;
  name?: string | null;
  email?: string | null;
  impersonatorId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
};

/** A provisioning job: everyone in a delegation's domain, or one person. */
export type DelegationJob = { delegationId: string } | { userId: string };

export type DelegationDeps = {
  integrations: IntegrationDeps;
  enqueue(job: DelegationJob): Promise<void>;
};

export type DelegationView = {
  id: string;
  provider: DelegationProviderId;
  domain: string;
  clientLabel: string;
  enabled: boolean;
  lastCheckedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  /** People connected through it, and how many of those connections are not working. */
  people: number;
  failing: number;
};

/** One delegation per provider and domain (unique index). */
function isDuplicate(error: unknown): boolean {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const err = e as { code?: string; constraint?: string; constraint_name?: string };
    if (err.code === "23505" && (err.constraint ?? err.constraint_name) === "delegation_credential_provider_domain_uq") return true;
  }
  return false;
}

function requireAdmin(actor: DelegationActor): void {
  if (actor.role !== "admin") throw new DelegationError("FORBIDDEN");
}

const auditActor = (actor: DelegationActor) => ({ id: actor.id, label: actorLabel(actor), impersonatorId: actor.impersonatorId ?? null });

const audit = (tx: Tx, actor: DelegationActor, action: AuditAction, row: { id: string; domain: string; provider: string }, data: Record<string, unknown>) =>
  recordAudit(tx, {
    action,
    actor: auditActor(actor),
    target: { type: "delegation", id: row.id, label: `${row.domain} (${row.provider})` },
    data,
    ip: actor.ip ?? null,
    userAgent: actor.userAgent ?? null,
  });

/** The key to seal, and its non-secret label: the service account's email or the app's client id. */
function keyFrom(input: DelegationKeyInput): { key: DelegationKey; clientLabel: string } {
  if (input.provider === "google") {
    const parsed = parseGoogleKeyFile(input.keyJson);
    if (!parsed.ok) throw new DelegationError("INVALID_KEY", parsed.message);
    return { key: parsed.key, clientLabel: parsed.key.clientEmail };
  }
  return { key: { tenantId: input.tenantId, clientId: input.clientId, clientSecret: input.clientSecret }, clientLabel: input.clientId };
}

const seal = (deps: DelegationDeps, id: string, key: DelegationKey) => deps.integrations.cipher.encrypt(JSON.stringify(key), id);

export async function listDelegations(db: Database, actor: DelegationActor): Promise<DelegationView[]> {
  requireAdmin(actor);
  const [rows, people] = await Promise.all([
    db
      .select({
        id: delegationCredential.id,
        provider: delegationCredential.provider,
        domain: delegationCredential.domain,
        clientLabel: delegationCredential.clientLabel,
        enabled: delegationCredential.enabled,
        lastCheckedAt: delegationCredential.lastCheckedAt,
        lastError: delegationCredential.lastError,
        createdAt: delegationCredential.createdAt,
      })
      .from(delegationCredential)
      .orderBy(asc(delegationCredential.domain), asc(delegationCredential.provider)),
    delegationPeople(db),
  ]);
  return rows.map((r) => ({ ...r, ...(people.get(r.id) ?? { people: 0, failing: 0 }) }));
}

async function loadDelegation(db: Database, id: string) {
  const [row] = await db.select().from(delegationCredential).where(eq(delegationCredential.id, id));
  if (!row) throw new DelegationError("NOT_FOUND");
  return row;
}

/** Adds a delegation (enabled) and queues connecting everyone in its domain. */
export async function addDelegation(deps: DelegationDeps, actor: DelegationActor, input: AddDelegationInput): Promise<string> {
  requireAdmin(actor);
  const data = addDelegationSchema.parse(input);
  const { key, clientLabel } = keyFrom(data);
  const id = newId();
  const row = { id, provider: data.provider, domain: data.domain };
  try {
    await deps.integrations.db.transaction(async (tx) => {
      await tx.insert(delegationCredential).values({ ...row, clientLabel, encryptedPayload: seal(deps, id, key), enabled: true, createdBy: actor.id });
      await audit(tx, actor, "delegation.added", row, { provider: data.provider, domain: data.domain, clientLabel });
    });
  } catch (error) {
    if (isDuplicate(error)) throw new DelegationError("DUPLICATE");
    throw error;
  }
  await deps.enqueue({ delegationId: id });
  return id;
}

/**
 * Replaces the key and/or turns the delegation on or off. Off: its people's connections stop being
 * used (marked invalid) but keep their calendar choices. On again, or a new key: everyone is
 * checked again by the provisioning job.
 */
export async function updateDelegation(deps: DelegationDeps, actor: DelegationActor, id: string, input: UpdateDelegationInput): Promise<void> {
  requireAdmin(actor);
  const data = updateDelegationSchema.parse(input);
  const current = await loadDelegation(deps.integrations.db, id);
  if (data.key && data.key.provider !== current.provider) throw new DelegationError("WRONG_PROVIDER");
  const replaced = data.key ? keyFrom(data.key) : null;
  const enabled = data.enabled ?? current.enabled;
  const now = deps.integrations.now();
  await deps.integrations.db.transaction(async (tx) => {
    await tx
      .update(delegationCredential)
      .set({
        enabled,
        ...(replaced && { encryptedPayload: seal(deps, id, replaced.key), clientLabel: replaced.clientLabel, lastError: null, lastCheckedAt: null }),
        ...(enabled && !current.enabled && { lastError: null }),
      })
      .where(eq(delegationCredential.id, id));
    if (!enabled && current.enabled) await invalidateDelegated(tx, id, DELEGATION_TURNED_OFF, now);
    if (enabled && (replaced || !current.enabled)) await revalidateDelegated(tx, id);
    await audit(tx, actor, "delegation.updated", current, {
      ...(data.enabled !== undefined && data.enabled !== current.enabled && { enabled }),
      ...(replaced && { keyReplaced: true, clientLabel: replaced.clientLabel }),
    });
  });
  if (enabled && (replaced || !current.enabled)) await deps.enqueue({ delegationId: id });
}

/** Removes the delegation and, by cascade, its people's delegated connections and calendar choices. */
export async function removeDelegation(deps: DelegationDeps, actor: DelegationActor, id: string): Promise<void> {
  requireAdmin(actor);
  const { db } = deps.integrations;
  const current = await loadDelegation(db, id);
  const people = await db.select({ userId: credential.userId }).from(credential).where(eq(credential.delegationCredentialId, id));
  await db.transaction(async (tx) => {
    await tx.delete(delegationCredential).where(eq(delegationCredential.id, id));
    await audit(tx, actor, "delegation.removed", current, { provider: current.provider, domain: current.domain, clientLabel: current.clientLabel, people: people.length });
  });
  // A destination calendar that went with it falls back to another of the person's calendars.
  for (const { userId } of people) await ensureDestination(db, userId);
}

export type CheckResult = { ok: true; calendars: number } | { ok: false; message: string };

/**
 * "Check": a fresh token for one address in the domain, then that person's calendar list. The
 * outcome is kept on the delegation (last check, last error); a success re-checks the people
 * whose connections are not working. Reads nothing but the number of calendars.
 */
export async function checkDelegation(deps: DelegationDeps, actor: DelegationActor, id: string, input: { email: string }): Promise<CheckResult> {
  requireAdmin(actor);
  const { email } = checkDelegationSchema.parse(input);
  const { db, cipher } = deps.integrations;
  const row = await loadDelegation(db, id);
  if (email.slice(email.lastIndexOf("@") + 1) !== row.domain) throw new DelegationError("WRONG_DOMAIN");
  const now = deps.integrations.now();
  const provider = getProvider(row.provider);
  let result: CheckResult;
  try {
    const fetch = deps.integrations.fetchFor(provider);
    // A cache of its own: the check always asks the provider for a new token.
    const cred = await delegatedCredential({ fetch, cache: new DelegatedTokenCache(1), now }, { id, provider: row.provider, version: "check" }, openDelegationKey(cipher, row), email);
    const calendars = await provider.calendar!.listCalendars({ credential: cred, fetch, saveCredential: async () => undefined, env: deps.integrations.env });
    result = { ok: true, calendars: calendars.length };
  } catch (error) {
    if (!(error instanceof IntegrationError)) throw error;
    result = { ok: false, message: error.message.slice(0, 500) };
  }
  await db
    .update(delegationCredential)
    .set({ lastCheckedAt: new Date(now), lastError: result.ok ? null : result.message })
    .where(eq(delegationCredential.id, id));
  if (result.ok && row.enabled) {
    await revalidateDelegated(db, id);
    await deps.enqueue({ delegationId: id });
  }
  return result;
}
