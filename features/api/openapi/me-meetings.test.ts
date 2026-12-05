import { describe, expect, it, vi } from "vitest";
import { POST as connect } from "@/app/api/v1/connect/route";
import { POST as poll } from "@/app/api/v1/connect/poll/route";
import { serializeMeeting } from "@/features/api/server/meetings";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { DEFAULT_SCOPES } from "@/lib/api/keys";
import { connectBody, connectResponse, fragment as meFragment, meResponse, pollBody, pollResponse } from "./me";
import { fragment as meetingsFragment, meetingResponse } from "./meetings";

vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", meetingServer: null }) }));
vi.mock("@/features/api/server/connect", () => ({
  startConnect: async (_db: unknown, input: { appName: unknown; scopes: unknown }) => ({
    loginToken: "L",
    pollToken: "P",
    expiresAt: new Date("2026-10-01T10:20:00Z"),
    scopes: [...DEFAULT_SCOPES],
    seen: input,
  }),
  pollConnect: async () => ({
    state: "approved",
    key: "oc_live_abcdefgh_x",
    keyPrefix: "oc_live_abcdefgh",
    appName: "App",
    scopes: ["profile:read"],
    user: { name: "Ada", email: "ada@example.com", username: "ada" },
  }),
}));

const post = (url: string, body: unknown) =>
  new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify(body) });

describe("me and meetings OpenAPI fragments", () => {
  it("build into a valid document", () => {
    const doc = buildOpenApi([meFragment, meetingsFragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths)).toEqual(["/api/v1/me", "/api/v1/me/key", "/api/v1/connect", "/api/v1/connect/poll", "/api/v1/meetings", "/api/v1/meetings/{id}"]);
  });

  it("parse a real serialized meeting", () => {
    const row = {
      id: "i1",
      userId: "u1",
      roomId: "room1",
      url: "https://meet.test/room1",
      title: "Standup",
      startAt: new Date("2026-10-01T10:00:00Z"),
      endAt: new Date("2026-10-01T10:30:00Z"),
      cancelledAt: null,
      createdAt: new Date("2026-10-01T09:00:00Z"),
    };
    expect(meetingResponse.parse(serializeMeeting(row))).toMatchObject({ id: "room1", title: "Standup" });
  });

  it("parse the me view", () => {
    const view = {
      name: "Ada",
      email: "ada@example.com",
      username: "ada",
      timeZone: "UTC",
      locale: "en",
      weekStart: 1,
      timeFormat: 24,
      bookingPageUrl: "https://cal.test/ada",
      appUrl: "https://cal.test",
      meetingServer: null,
      key: { name: "App", scopes: ["profile:read"] },
    };
    expect(meResponse.parse(view)).toEqual(view);
  });

  it("keep the connect body copy in step with the route, which accepts it and answers what the copy says", async () => {
    const body = connectBody.parse({ name: "Soluma Mail", scopes: ["bookings:read"] });
    const res = await connect(post("https://cal.test/api/v1/connect", body));
    expect(res.status).toBe(201);
    expect(connectResponse.safeParse((await res.json()).data).success).toBe(true);
  });

  it("keep the poll body copy in step with the route", async () => {
    const res = await poll(post("https://cal.test/api/v1/connect/poll", pollBody.parse({ token: "P" })));
    expect(res.status).toBe(200);
    expect(pollResponse.safeParse(await res.json()).success).toBe(true);
  });
});
