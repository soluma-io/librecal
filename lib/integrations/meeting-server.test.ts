import { describe, expect, it } from "vitest";
import { IntegrationError } from "./errors";
import { createMeetingRoom, deleteMeetingRoom, updateMeetingRoom } from "./meeting-server";
import type { FetchLike } from "./types";

const server = { url: "http://meet:3000/call/api", secret: "s".repeat(32), name: "Team Meet" };
const meeting = { uid: "bk_123", title: "Intro call", start: Date.UTC(2026, 11, 1, 15), end: Date.UTC(2026, 11, 1, 15, 30) };

type Call = { url: string; method?: string; headers: Record<string, string>; body?: unknown };

function fake(status: number, body?: unknown): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init = {}) => {
    calls.push({
      url,
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { fetch, calls };
}

describe("meeting server (INT-016)", () => {
  it("creates one room per booking with the booking uid, UTC times and the bearer secret", async () => {
    const { fetch, calls } = fake(201, { id: "r1", url: "https://meet.example.com/call/r1" });
    await expect(createMeetingRoom(fetch, server, meeting)).resolves.toEqual({ meetingId: "r1", url: "https://meet.example.com/call/r1" });
    expect(calls[0]).toMatchObject({
      url: "http://meet:3000/call/api/rooms",
      method: "POST",
      headers: { authorization: `Bearer ${server.secret}`, "content-type": "application/json" },
      body: { bookingUid: "bk_123", title: "Intro call", startTime: "2026-12-01T15:00:00.000Z", endTime: "2026-12-01T15:30:00.000Z" },
    });
  });

  it("refuses an answer without an id or with a non-http link", async () => {
    await expect(createMeetingRoom(fake(201, { url: "https://x/y" }).fetch, server, meeting)).rejects.toThrow(IntegrationError);
    await expect(createMeetingRoom(fake(201, { id: "r1", url: "javascript:alert(1)" }).fetch, server, meeting)).rejects.toThrow("no room link");
  });

  it("maps server errors to retryable and auth failures to auth", async () => {
    await expect(createMeetingRoom(fake(502).fetch, server, meeting)).rejects.toMatchObject({ kind: "transient" });
    await expect(createMeetingRoom(fake(401).fetch, server, meeting)).rejects.toMatchObject({ kind: "auth" });
  });

  it("moves a room with PATCH and deletes it, treating 404 as already gone", async () => {
    const patch = fake(200, { id: "r1", url: "https://meet.example.com/call/r1" });
    await updateMeetingRoom(patch.fetch, server, "r1", meeting);
    expect(patch.calls[0]).toMatchObject({ url: "http://meet:3000/call/api/rooms/r1", method: "PATCH", body: { startTime: "2026-12-01T15:00:00.000Z" } });

    const del = fake(204);
    await deleteMeetingRoom(del.fetch, server, "r1");
    expect(del.calls[0]).toMatchObject({ url: "http://meet:3000/call/api/rooms/r1", method: "DELETE" });
    await expect(deleteMeetingRoom(fake(404).fetch, server, "gone")).resolves.toBeUndefined();
    await expect(deleteMeetingRoom(fake(500).fetch, server, "r1")).rejects.toMatchObject({ kind: "transient" });
  });

  it("encodes the room id in the path", async () => {
    const { fetch, calls } = fake(204);
    await deleteMeetingRoom(fetch, server, "a/b");
    expect(calls[0]?.url).toBe("http://meet:3000/call/api/rooms/a%2Fb");
  });
});
