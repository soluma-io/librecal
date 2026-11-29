import type { MeetingServer } from "@/lib/env";
import { ensureOk, IntegrationError } from "./errors";
import type { FetchLike, MeetingInput } from "./types";

/**
 * The operator's own meeting server (INT-016), e.g. a LiveKit Meet deployment with a small rooms
 * API. Configured by the operator (MEETING_SERVER_URL/SECRET), not per user, so it needs no
 * credential row: every host's bookings get a room from it.
 *
 *   POST   {url}/rooms        {bookingUid, title, startTime, endTime} -> 201/200 {id, url}
 *   PATCH  {url}/rooms/{id}   {title, startTime, endTime}             -> 200 {id, url}
 *   DELETE {url}/rooms/{id}                                           -> 204 (404: already gone)
 *
 * Times are ISO 8601 in UTC. Requests carry `Authorization: Bearer <secret>`. Creating is
 * idempotent per bookingUid on the server side, so a job retry gets the same room back.
 */

export const MEETING_SERVER_PROVIDER = "meeting_server";

const iso = (ms: number) => new Date(ms).toISOString();

const payload = (m: MeetingInput) => ({ title: m.title.slice(0, 200), startTime: iso(m.start), endTime: iso(m.end) });

function headers(server: MeetingServer, json: boolean): Record<string, string> {
  return { authorization: `Bearer ${server.secret}`, ...(json && { "content-type": "application/json" }) };
}

const roomUrl = (server: MeetingServer, id: string) => `${server.url}/rooms/${encodeURIComponent(id)}`;

/** Only http(s) links may become a booking's location (they are shown and emailed as links). */
function safeLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function createMeetingRoom(
  fetch: FetchLike,
  server: MeetingServer,
  m: MeetingInput,
): Promise<{ meetingId: string; url: string }> {
  const res = await ensureOk(
    await fetch(`${server.url}/rooms`, {
      method: "POST",
      headers: headers(server, true),
      body: JSON.stringify({ bookingUid: m.uid, ...payload(m) }),
    }),
    `${server.name} create room`,
  );
  const json = (await res.json().catch(() => ({}))) as { id?: unknown; url?: unknown };
  const url = safeLink(json.url);
  if (typeof json.id !== "string" || !json.id || !url) {
    throw new IntegrationError("invalid", `${server.name} returned no room link`);
  }
  return { meetingId: json.id, url };
}

export async function updateMeetingRoom(fetch: FetchLike, server: MeetingServer, meetingId: string, m: MeetingInput): Promise<void> {
  await ensureOk(
    await fetch(roomUrl(server, meetingId), { method: "PATCH", headers: headers(server, true), body: JSON.stringify(payload(m)) }),
    `${server.name} update room`,
  );
}

export async function deleteMeetingRoom(fetch: FetchLike, server: MeetingServer, meetingId: string): Promise<void> {
  const res = await fetch(roomUrl(server, meetingId), { method: "DELETE", headers: headers(server, false) });
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return;
  }
  await ensureOk(res, `${server.name} delete room`);
}
