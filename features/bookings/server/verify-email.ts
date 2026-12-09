import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, lt } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { bookerEmailCode } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { newId } from "@/lib/ids";

/** Booker email verification (EVT-022): a six-digit code, stored only as a keyed hash. */

export const BOOKER_CODE_TTL_MS = 10 * 60_000;
export const BOOKER_CODE_MAX_ATTEMPTS = 5;
const PRUNE_AFTER_EXPIRY_MS = 24 * 60 * 60_000;

const hashCode = (eventTypeId: string, email: string, code: string): Buffer =>
  createHmac("sha256", getEnv().AUTH_SECRET).update(`${eventTypeId}:${email}:${code}`).digest();

/** Creates a code for this address and event type. The caller emails it; it is never logged. */
export async function sendBookerCode(db: Database, input: { eventTypeId: string; email: string; now: number }): Promise<{ code: string }> {
  const email = input.email.toLowerCase();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.insert(bookerEmailCode).values({
    id: newId(),
    eventTypeId: input.eventTypeId,
    email,
    codeHash: hashCode(input.eventTypeId, email, code).toString("hex"),
    expiresAt: new Date(input.now + BOOKER_CODE_TTL_MS),
    createdAt: new Date(input.now),
  });
  return { code };
}

/** The code passed its check, but another booking used it up first. */
export class BookerCodeUsed extends Error {
  constructor() {
    super("BOOKER_CODE_USED");
    this.name = "BookerCodeUsed";
  }
}

/**
 * Checks `code` against the newest unexpired, unconsumed code. Every check counts as an attempt
 * (the sixth and later fail even when right). A right code is not used up here: the caller passes
 * the returned id to `consumeBookerCode` inside the booking transaction, so a booking that is then
 * refused leaves the code for the next try. Returns null for a wrong, locked or missing code.
 */
export async function checkBookerCode(db: Database, input: { eventTypeId: string; email: string; code: string; now: number }): Promise<string | null> {
  const email = input.email.toLowerCase();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(bookerEmailCode)
      .where(
        and(
          eq(bookerEmailCode.eventTypeId, input.eventTypeId),
          eq(bookerEmailCode.email, email),
          gt(bookerEmailCode.expiresAt, new Date(input.now)),
          isNull(bookerEmailCode.consumedAt),
        ),
      )
      .orderBy(desc(bookerEmailCode.createdAt))
      .limit(1)
      .for("update");
    if (!row) return null;
    const attempts = row.attempts + 1;
    const expected = Buffer.from(row.codeHash, "hex");
    const given = hashCode(input.eventTypeId, email, input.code);
    const ok = attempts <= BOOKER_CODE_MAX_ATTEMPTS && expected.length === given.length && timingSafeEqual(expected, given);
    await tx.update(bookerEmailCode).set({ attempts }).where(eq(bookerEmailCode.id, row.id));
    return ok ? row.id : null;
  });
}

/**
 * Uses up a checked code inside the transaction that makes the booking. When a concurrent booking
 * used it first, throws `BookerCodeUsed` so this booking rolls back.
 */
export async function consumeBookerCode(tx: Tx, id: string, now: number): Promise<void> {
  const used = await tx
    .update(bookerEmailCode)
    .set({ consumedAt: new Date(now) })
    .where(and(eq(bookerEmailCode.id, id), isNull(bookerEmailCode.consumedAt)))
    .returning({ id: bookerEmailCode.id });
  if (!used.length) throw new BookerCodeUsed();
}

/** Maintenance: codes that expired more than a day ago. */
export async function pruneBookerCodes(db: Database, now: number): Promise<void> {
  await db.delete(bookerEmailCode).where(lt(bookerEmailCode.expiresAt, new Date(now - PRUNE_AFTER_EXPIRY_MS)));
}
