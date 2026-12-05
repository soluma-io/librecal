import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearOptOut, inboundKeyword, isOptedOut, recordOptOut } from "@/features/workflows/server/sms-opt-out";
import { twilioSignature } from "@/lib/integrations/sms/twilio";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const TOKEN = "twilio-test-auth-token";
const SECRET = "h".repeat(32);
const PHONE = "+14155550100";

const settings = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("@/lib/env", () => ({ getEnv: () => settings.env }));

const { POST } = await import("@/app/api/sms/inbound/[provider]/route");

const ctx = (provider: string) => ({ params: Promise.resolve({ provider }) }) as never;

function twilioRequest(body: string, opts: { signedUrl?: string; query?: string; token?: string; signature?: string | null } = {}) {
  const params = Object.entries({ From: PHONE, Body: body, To: "+14155550199" });
  const query = opts.query ?? "";
  const signedUrl = opts.signedUrl ?? `https://cal.example.test/api/sms/inbound/twilio${query}`;
  const signature = opts.signature === undefined ? twilioSignature(opts.token ?? TOKEN, signedUrl, params) : opts.signature;
  return new Request(`http://127.0.0.1:3000/api/sms/inbound/twilio${query}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(signature ? { "x-twilio-signature": signature } : {}) },
    body: new URLSearchParams(params).toString(),
  });
}

const httpRequest = (secret: string | null, payload: unknown = { from: PHONE, body: "STOP" }) =>
  new Request("http://127.0.0.1:3000/api/sms/inbound/http", {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
    body: JSON.stringify(payload),
  });

beforeEach(async () => {
  await resetDatabase(db);
  settings.env = { APP_URL: "https://cal.example.test", SMS_PROVIDER: "twilio", TWILIO_AUTH_TOKEN: TOKEN, SMS_INBOUND_SECRET: SECRET };
});

describe("inboundKeyword", () => {
  it("matches the whole trimmed message, case-insensitively", () => {
    for (const word of ["STOP", "stopall", " Unsubscribe ", "cancel", "End", "QUIT"]) expect(inboundKeyword(word)).toBe("stop");
    for (const word of ["START", "unstop", "yes"]) expect(inboundKeyword(word)).toBe("start");
    for (const word of ["please stop", "stop it", "", "maybe"]) expect(inboundKeyword(word)).toBeNull();
  });
});

describe("opt-out store", () => {
  it("records once, reads and clears", async () => {
    expect(await isOptedOut(db, PHONE)).toBe(false);
    await recordOptOut(db, PHONE, "inbound");
    await recordOptOut(db, PHONE, "provider");
    expect(await isOptedOut(db, PHONE)).toBe(true);
    await clearOptOut(db, PHONE);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });
});

describe("POST /api/sms/inbound/twilio", () => {
  it("records STOP and clears it on START, answering empty TwiML", async () => {
    const stop = await POST(twilioRequest("STOP"), ctx("twilio"));
    expect(stop.status).toBe(200);
    expect(await stop.text()).toBe("<Response/>");
    expect(await isOptedOut(db, PHONE)).toBe(true);
    expect((await POST(twilioRequest("start"), ctx("twilio"))).status).toBe(200);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("ignores other messages without recording", async () => {
    expect((await POST(twilioRequest("what time?"), ctx("twilio"))).status).toBe(200);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("refuses a bad or missing signature and records nothing", async () => {
    expect((await POST(twilioRequest("STOP", { token: "wrong" }), ctx("twilio"))).status).toBe(403);
    expect((await POST(twilioRequest("STOP", { signature: null }), ctx("twilio"))).status).toBe(403);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("verifies over APP_URL, not the internal request URL", async () => {
    // The Request is for http://127.0.0.1:3000; Twilio signed https://cal.example.test.
    expect((await POST(twilioRequest("STOP"), ctx("twilio"))).status).toBe(200);
    await clearOptOut(db, PHONE);
    const internal = twilioRequest("STOP", { signedUrl: "http://127.0.0.1:3000/api/sms/inbound/twilio" });
    expect((await POST(internal, ctx("twilio"))).status).toBe(403);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("includes the query string in the signed URL", async () => {
    expect((await POST(twilioRequest("STOP", { query: "?a=1" }), ctx("twilio"))).status).toBe(200);
    await clearOptOut(db, PHONE);
    const wrong = twilioRequest("STOP", { query: "?a=1", signedUrl: "https://cal.example.test/api/sms/inbound/twilio" });
    expect((await POST(wrong, ctx("twilio"))).status).toBe(403);
  });

  it("is 404 when the configured provider is http, or none", async () => {
    settings.env = { ...settings.env, SMS_PROVIDER: "http" };
    expect((await POST(twilioRequest("STOP"), ctx("twilio"))).status).toBe(404);
    settings.env = { ...settings.env, SMS_PROVIDER: "none" };
    expect((await POST(twilioRequest("STOP"), ctx("twilio"))).status).toBe(404);
    expect((await POST(httpRequest(SECRET), ctx("http"))).status).toBe(404);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });
});

describe("POST /api/sms/inbound/http", () => {
  beforeEach(() => {
    settings.env = { ...settings.env, SMS_PROVIDER: "http" };
  });

  it("records STOP and clears on START with the secret", async () => {
    expect((await POST(httpRequest(SECRET), ctx("http"))).status).toBe(200);
    expect(await isOptedOut(db, PHONE)).toBe(true);
    expect((await POST(httpRequest(SECRET, { from: "+1 (415) 555-0100", body: "Start" }), ctx("http"))).status).toBe(200);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("refuses a wrong or missing secret", async () => {
    expect((await POST(httpRequest("x".repeat(32)), ctx("http"))).status).toBe(403);
    expect((await POST(httpRequest(null), ctx("http"))).status).toBe(403);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("refuses everything, without reading the body, when no secret is configured", async () => {
    settings.env = { ...settings.env, SMS_INBOUND_SECRET: undefined };
    const request = httpRequest("anything");
    const response = await POST(request, ctx("http"));
    expect(response.status).toBe(403);
    expect(request.bodyUsed).toBe(false);
    expect(await isOptedOut(db, PHONE)).toBe(false);
  });

  it("is 404 for the twilio route", async () => {
    expect((await POST(twilioRequest("STOP"), ctx("twilio"))).status).toBe(404);
  });
});
