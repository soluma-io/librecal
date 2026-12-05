import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IntegrationError } from "@/lib/integrations/errors";
import { createTwilioSender, twilioSignature, validTwilioSignature } from "./twilio";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as { status: number; body: unknown };

function fakeFetch(name: string) {
  const calls: { url: string; init: RequestInit }[] = [];
  const { status, body } = fixture(name);
  const fetch = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

const base = { accountSid: "ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", authToken: "tok", from: "+14155550199" };

describe("createTwilioSender", () => {
  it("posts a form with basic auth and returns the message sid", async () => {
    const { fetch, calls } = fakeFetch("twilio-message-created");
    const result = await createTwilioSender({ ...base, fetch }).send({ to: "+14155550100", body: "Hello" });
    expect(result).toEqual({ ok: true, providerId: "SMbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" });
    expect(calls[0].url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${base.accountSid}/Messages.json`);
    const init = calls[0].init;
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(headers.authorization).toBe(`Basic ${Buffer.from(`${base.accountSid}:tok`).toString("base64")}`);
    const form = new URLSearchParams(init.body as string);
    expect(Object.fromEntries(form)).toEqual({ To: "+14155550100", Body: "Hello", From: "+14155550199" });
  });

  it("prefers the messaging service over From", async () => {
    const { fetch, calls } = fakeFetch("twilio-message-created");
    await createTwilioSender({ ...base, messagingServiceSid: "MGx", fetch }).send({ to: "+14155550100", body: "Hi" });
    const form = new URLSearchParams(calls[0].init.body as string);
    expect(form.get("MessagingServiceSid")).toBe("MGx");
    expect(form.has("From")).toBe(false);
  });

  it("reports an unsubscribed recipient (21610) as a permanent opt-out", async () => {
    const result = await createTwilioSender({ ...base, fetch: fakeFetch("twilio-error-21610").fetch }).send({ to: "+14155550100", body: "x" });
    expect(result).toMatchObject({ ok: false, permanent: true, optedOut: true });
  });

  it("treats other 4xx as permanent and 5xx as retryable", async () => {
    const invalid = await createTwilioSender({ ...base, fetch: fakeFetch("twilio-error-21211").fetch }).send({ to: "+1", body: "x" });
    expect(invalid).toMatchObject({ ok: false, permanent: true, optedOut: false });
    const down = await createTwilioSender({ ...base, fetch: fakeFetch("twilio-error-500").fetch }).send({ to: "+14155550100", body: "x" });
    expect(down).toMatchObject({ ok: false, permanent: false, optedOut: false });
  });

  it("does not throw on network errors, and does not retry a refused address", async () => {
    const offline = createTwilioSender({ ...base, fetch: async () => { throw new IntegrationError("transient", "Request failed"); } });
    expect(await offline.send({ to: "+14155550100", body: "x" })).toMatchObject({ ok: false, permanent: false });
    const refused = createTwilioSender({ ...base, fetch: async () => { throw new IntegrationError("invalid", "not allowed"); } });
    expect(await refused.send({ to: "+14155550100", body: "x" })).toMatchObject({ ok: false, permanent: true });
  });
});

describe("Twilio signature", () => {
  const signed = fixture("twilio-inbound-stop") as unknown as { authToken: string; url: string; params: Record<string, string>; signature: string };
  const params = Object.entries(signed.params);

  it("verifies the recorded inbound request", () => {
    expect(twilioSignature(signed.authToken, signed.url, params)).toBe(signed.signature);
    expect(validTwilioSignature(signed.authToken, signed.url, params, signed.signature)).toBe(true);
  });

  it("rejects another URL, token, body or a missing header", () => {
    expect(validTwilioSignature(signed.authToken, "http://127.0.0.1:3000/api/sms/inbound/twilio", params, signed.signature)).toBe(false);
    expect(validTwilioSignature("other", signed.url, params, signed.signature)).toBe(false);
    expect(validTwilioSignature(signed.authToken, signed.url, [...params, ["Body", "START"]], signed.signature)).toBe(false);
    expect(validTwilioSignature(signed.authToken, signed.url, params, null)).toBe(false);
  });
});
