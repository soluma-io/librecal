import { createHmac, timingSafeEqual } from "node:crypto";
import { IntegrationError } from "@/lib/integrations/errors";
import type { FetchLike } from "@/lib/integrations/types";
import type { SmsResult, SmsSender } from "./types";

export type TwilioOptions = {
  accountSid: string;
  authToken: string;
  from?: string | null;
  messagingServiceSid?: string | null;
  fetch: FetchLike;
};

/** Twilio error 21610: the recipient replied STOP to this sender. */
const UNSUBSCRIBED = 21610;

/** The failure for a thrown fetch: a refused address is permanent, a network error is not. */
export function failureFor(error: unknown): SmsResult {
  const permanent = error instanceof IntegrationError && error.kind !== "transient" && error.kind !== "rate_limited";
  return { ok: false, permanent, optedOut: false, error: error instanceof Error ? error.message : "Request failed" };
}

/** X-Twilio-Signature: base64 HMAC-SHA1 over the full URL plus each form parameter (name then value) sorted by name. */
export function twilioSignature(authToken: string, url: string, params: Iterable<[string, string]>): string {
  const sorted = [...params].sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  return createHmac("sha1", authToken)
    .update(url + sorted.map(([k, v]) => k + v).join(""))
    .digest("base64");
}

export function validTwilioSignature(authToken: string, url: string, params: Iterable<[string, string]>, given: string | null): boolean {
  if (!given) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function createTwilioSender(options: TwilioOptions): SmsSender {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(options.accountSid)}/Messages.json`;
  const auth = `Basic ${Buffer.from(`${options.accountSid}:${options.authToken}`).toString("base64")}`;
  return {
    provider: "twilio",
    async send({ to, body }) {
      const form = new URLSearchParams({ To: to, Body: body });
      if (options.messagingServiceSid) form.set("MessagingServiceSid", options.messagingServiceSid);
      else if (options.from) form.set("From", options.from);
      let response: Response;
      try {
        response = await options.fetch(url, {
          method: "POST",
          headers: { authorization: auth, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body: form.toString(),
        });
      } catch (error) {
        return failureFor(error);
      }
      const json = (await response.json().catch(() => ({}))) as { sid?: unknown; code?: unknown };
      if (response.ok) return { ok: true, providerId: typeof json.sid === "string" ? json.sid : "" };
      const optedOut = json.code === UNSUBSCRIBED;
      return {
        ok: false,
        permanent: optedOut || (response.status >= 400 && response.status < 500 && response.status !== 429),
        optedOut,
        // Twilio's message can quote the number; keep the status and code only.
        error: `Twilio HTTP ${response.status}${typeof json.code === "number" ? ` (code ${json.code})` : ""}`,
      };
    },
  };
}
