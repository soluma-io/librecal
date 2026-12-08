import { and, eq } from "drizzle-orm";
import type { Database, DbOrTx, Tx } from "@/db/client";
import { attendee, booking, eventType } from "@/db/schema";
import { LocationChoiceError, resolveLocation } from "@/features/bookings/location";
import { loadEventTypeViews } from "@/features/event-types/server/service";
import { type TeamActor, mayTeam } from "@/features/teams/server/actor";
import { newId } from "@/lib/ids";
import { findBlockedEmail, recordBlocked } from "@/features/blocklist/server/check";
import { ACTIVE, type AttendeeRow, BlockedFailure, BookingFailure, type BookingRow, isHostOf } from "./core";
import { refreshDisplay } from "./host-data";

/**
 * Editing a booking that already exists, keeping its time and uid (BKG-016): a new location, or
 * more guests. Each change bumps `sequence`, so calendar clients replace the event (RFC 5546), as
 * for reschedules and cancellations. The organizer, an active host, or an admin of the booking's
 * team may; anyone else is told there is no such booking. Seated bookings are refused: their
 * attendees are separate seats.
 */

export const MAX_LOCATION_VALUE = 500;
export const MAX_ADDED_GUESTS = 10;

export type StoredLocation = { kind: string; value: string | null };

/** One of the event type's own locations (as the booking page picks), or a free one the host types. */
export type LocationChange =
  | { index: number; phone?: string }
  | { kind: "link" | "in_person" | "phone_host"; value: string };

export type EditHook<T> = (tx: Tx, row: BookingRow, extra: T) => Promise<void>;

type Context = { row: BookingRow; et: typeof eventType.$inferSelect };

/** Reads the booking and checks the actor may edit it; the row is locked later, in the transaction. */
async function authorize(db: DbOrTx, actor: TeamActor, bookingId: string): Promise<Context> {
  const [found] = await db
    .select({ row: booking, et: eventType })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(and(eq(booking.id, bookingId)));
  if (!found) throw new BookingFailure("NOT_FOUND");
  const [hosted] = await db
    .select({ id: booking.id })
    .from(booking)
    .where(and(eq(booking.id, bookingId), isHostOf(actor.id)));
  if (!hosted) {
    let teamId = found.et.teamId;
    if (!teamId && found.et.parentId) {
      const [parent] = await db.select({ teamId: eventType.teamId }).from(eventType).where(eq(eventType.id, found.et.parentId));
      teamId = parent?.teamId ?? null;
    }
    if (!teamId || !(await mayTeam(db, actor, teamId, "manage"))) throw new BookingFailure("NOT_FOUND");
  }
  return found;
}

/** The checks that need the locked row: still active, not over, not a seated event. */
function assertEditable(row: BookingRow, et: Context["et"], now: number) {
  if (!(ACTIVE as readonly string[]).includes(row.status) || row.status === "awaiting_payment") throw new BookingFailure("ALREADY_CANCELLED");
  if (row.endAt.getTime() <= now) throw new BookingFailure("IN_PAST");
  if (et.seatsPerSlot !== null) throw new BookingFailure("NOT_ALLOWED", "seated");
}

async function lockRow(tx: Tx, bookingId: string): Promise<BookingRow> {
  const [row] = await tx.select().from(booking).where(eq(booking.id, bookingId)).for("update");
  if (!row) throw new BookingFailure("NOT_FOUND");
  return row;
}

function chosenLocation(change: LocationChange, et: Context["et"], locations: Awaited<ReturnType<typeof loadEventTypeViews>>[number]["locations"], jitsiBaseUrl: string) {
  if ("index" in change) {
    const chosen = resolveLocation(locations, { index: change.index, phone: change.phone }, { jitsiBaseUrl, eventSlug: et.slug });
    if (!chosen) throw new LocationChoiceError("location");
    return chosen;
  }
  const value = change.value.trim();
  if (!value || value.length > MAX_LOCATION_VALUE) throw new LocationChoiceError("location");
  if (change.kind === "link" && !/^https:\/\/\S+$/.test(value)) throw new LocationChoiceError("location");
  return { kind: change.kind, value };
}

/**
 * Sets the booking's location. `onCommit` runs in the same transaction with the location before
 * the change (null: it had none), so the follow-up job can name it: by the time the job runs the
 * row holds the new one.
 */
export async function changeLocation(
  db: Database,
  input: {
    actorId: TeamActor;
    bookingId: string;
    location: LocationChange;
    now: number;
    jitsiBaseUrl?: string;
    onCommit: EditHook<StoredLocation | null>;
  },
): Promise<BookingRow> {
  const first = await authorize(db, input.actorId, input.bookingId);
  assertEditable(first.row, first.et, input.now);
  const [view] = await loadEventTypeViews(db, [first.et]);
  const chosen = chosenLocation(input.location, first.et, view?.locations ?? [], input.jitsiBaseUrl ?? "https://meet.jit.si");
  return refreshDisplay(
    db.transaction(async (tx) => {
      const row = await lockRow(tx, input.bookingId);
      assertEditable(row, first.et, input.now);
      const previous = row.locationKind ? { kind: row.locationKind, value: row.locationValue } : null;
      const [next] = await tx
        .update(booking)
        .set({ locationKind: chosen.kind, locationValue: chosen.value, sequence: row.sequence + 1 })
        .where(eq(booking.id, row.id))
        .returning();
      await input.onCommit(tx, next, previous);
      return next;
    }),
  );
}

/**
 * Adds guests: lower-cased, deduplicated, those already on the booking skipped. The total stays
 * within the event type's `maxGuests`, and none may be on the server's blocklist (ADM-015). New
 * attendees take the booker's time zone and locale. Returns the rows added (none: nothing changed
 * and no job is queued).
 */
export async function addGuests(
  db: Database,
  input: { actorId: TeamActor; bookingId: string; emails: string[]; now: number; onCommit: EditHook<AttendeeRow[]> },
): Promise<AttendeeRow[]> {
  try {
    return await insertGuests(db, input);
  } catch (error) {
    if (error instanceof BlockedFailure) await recordBlocked(db, error.match, { now: input.now, bookingId: input.bookingId });
    throw error;
  }
}

async function insertGuests(db: Database, input: Parameters<typeof addGuests>[1]): Promise<AttendeeRow[]> {
  const first = await authorize(db, input.actorId, input.bookingId);
  assertEditable(first.row, first.et, input.now);
  const wanted = [...new Set(input.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length > MAX_ADDED_GUESTS) throw new BookingFailure("TOO_MANY_GUESTS");
  return refreshDisplay(
    db.transaction(async (tx) => {
      const row = await lockRow(tx, input.bookingId);
      assertEditable(row, first.et, input.now);
      const people = await tx.select().from(attendee).where(eq(attendee.bookingId, row.id)).orderBy(attendee.createdAt);
      const known = new Set(people.map((p) => p.email.toLowerCase()));
      const fresh = wanted.filter((e) => !known.has(e));
      if (!fresh.length) return [];
      const guests = people.filter((p) => p.isGuest).length;
      if (guests + fresh.length > first.et.maxGuests) throw new BookingFailure("TOO_MANY_GUESTS");
      const blocked = await findBlockedEmail(tx, fresh.map((email) => ({ email, role: "guest" as const })));
      if (blocked) throw new BlockedFailure(blocked);
      const booker = people.find((p) => !p.isGuest) ?? people[0];
      const added = await tx
        .insert(attendee)
        .values(fresh.map((email) => ({ id: newId(), bookingId: row.id, name: email, email, timeZone: booker?.timeZone ?? row.timeZone, locale: booker?.locale ?? "en", isGuest: true })))
        .returning();
      const [next] = await tx.update(booking).set({ sequence: row.sequence + 1 }).where(eq(booking.id, row.id)).returning();
      await input.onCommit(tx, next, added);
      return added;
    }),
  );
}
