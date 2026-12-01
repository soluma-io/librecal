import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { apiMeeting } from "@/db/schema";
import { createMeetingRoom, deleteMeetingRoom, updateMeetingRoom } from "@/lib/integrations/meeting-server";
import type { FetchLike } from "@/lib/integrations/types";
import type { MeetingServer } from "@/lib/env";
import { newId } from "@/lib/ids";

/**
 * Meeting rooms on the own meeting server (INT-016) that people make through the API (INT-018):
 * an instant meeting, or a room for an event in their own calendar. The rooms of bookings stay
 * with their bookings and are not reachable here.
 */

const MIN = 60_000;
export const MAX_MEETING_MS = 24 * 60 * MIN;
export const MAX_AHEAD_MS = 400 * 24 * 60 * MIN;
/** A room may start a little in the past (an instant meeting a few seconds late). */
const PAST_GRACE_MS = 15 * MIN;
const MAX_OPEN_ROOMS = 200;

const isoTime = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), "must be an ISO 8601 time").transform((v) => Date.parse(v));
const title = z.string().trim().min(1).max(200);

export const createMeetingInput = z.object({ title, start: isoTime, end: isoTime }).strict();
export const updateMeetingInput = z
  .object({ title: title.optional(), start: isoTime.optional(), end: isoTime.optional() })
  .strict()
  .refine((v) => v.title !== undefined || v.start !== undefined || v.end !== undefined, "give at least one of title, start, end");

export class MeetingInputError extends Error {}

function checkTimes(start: number, end: number, now: number) {
  if (end <= start) throw new MeetingInputError("end must be after start");
  if (end - start > MAX_MEETING_MS) throw new MeetingInputError("a room lasts at most 24 hours");
  if (end < now - PAST_GRACE_MS) throw new MeetingInputError("the meeting is over already");
  if (start > now + MAX_AHEAD_MS) throw new MeetingInputError("the meeting is too far ahead");
}

type Row = typeof apiMeeting.$inferSelect;

export const serializeMeeting = (r: Row) => ({
  id: r.roomId,
  url: r.url,
  title: r.title,
  start: r.startAt.toISOString(),
  end: r.endAt.toISOString(),
  createdAt: r.createdAt.toISOString(),
});

export type MeetingDeps = { db: Database; server: MeetingServer; fetch: FetchLike; now: number };

export async function createApiMeeting(deps: MeetingDeps, userId: string, input: z.infer<typeof createMeetingInput>) {
  checkTimes(input.start, input.end, deps.now);
  const open = await deps.db.$count(apiMeeting, and(eq(apiMeeting.userId, userId), isNull(apiMeeting.cancelledAt), gt(apiMeeting.endAt, new Date(deps.now))));
  if (open >= MAX_OPEN_ROOMS) throw new MeetingInputError("too many open rooms; cancel some first");
  const id = newId();
  // The meeting server keys rooms by booking uid; ours carry a prefix of their own.
  const room = await createMeetingRoom(deps.fetch, deps.server, { uid: `api_${id}`, title: input.title, start: input.start, end: input.end });
  const [row] = await deps.db
    .insert(apiMeeting)
    .values({ id, userId, roomId: room.meetingId, url: room.url, title: input.title, startAt: new Date(input.start), endAt: new Date(input.end) })
    .returning();
  return serializeMeeting(row);
}

async function ownRoom(db: Database, userId: string, roomId: string): Promise<Row | null> {
  if (!roomId || roomId.length > 128) return null;
  const [row] = await db.select().from(apiMeeting).where(and(eq(apiMeeting.roomId, roomId), eq(apiMeeting.userId, userId), isNull(apiMeeting.cancelledAt)));
  return row ?? null;
}

export async function getApiMeeting(db: Database, userId: string, roomId: string) {
  const row = await ownRoom(db, userId, roomId);
  return row ? serializeMeeting(row) : null;
}

/** The person's rooms that haven't ended, soonest first. */
export async function listApiMeetings(db: Database, userId: string, now: number) {
  const rows = await db
    .select()
    .from(apiMeeting)
    .where(and(eq(apiMeeting.userId, userId), isNull(apiMeeting.cancelledAt), gt(apiMeeting.endAt, new Date(now))))
    .orderBy(asc(apiMeeting.startAt))
    .limit(100);
  return rows.map(serializeMeeting);
}

export async function updateApiMeeting(deps: MeetingDeps, userId: string, roomId: string, input: z.infer<typeof updateMeetingInput>) {
  const row = await ownRoom(deps.db, userId, roomId);
  if (!row) return null;
  const next = { title: input.title ?? row.title, start: input.start ?? row.startAt.getTime(), end: input.end ?? row.endAt.getTime() };
  checkTimes(next.start, next.end, deps.now);
  await updateMeetingRoom(deps.fetch, deps.server, row.roomId, { uid: `api_${row.id}`, ...next });
  const [updated] = await deps.db
    .update(apiMeeting)
    .set({ title: next.title, startAt: new Date(next.start), endAt: new Date(next.end) })
    .where(eq(apiMeeting.id, row.id))
    .returning();
  return serializeMeeting(updated);
}

/** Cancels the room on the meeting server (a call in it ends) and here. */
export async function cancelApiMeeting(deps: MeetingDeps, userId: string, roomId: string): Promise<boolean> {
  const row = await ownRoom(deps.db, userId, roomId);
  if (!row) return false;
  await deleteMeetingRoom(deps.fetch, deps.server, row.roomId);
  await deps.db.update(apiMeeting).set({ cancelledAt: new Date(deps.now) }).where(eq(apiMeeting.id, row.id));
  return true;
}
