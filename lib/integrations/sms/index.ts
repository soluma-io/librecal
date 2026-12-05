import { createSafeFetch } from "@/lib/integrations/safe-fetch";
import type { FetchLike } from "@/lib/integrations/types";
import { createHttpSender } from "./http";
import { createTwilioSender } from "./twilio";
import type { SmsEnv, SmsSender } from "./types";

export { toE164 } from "./e164";
export { createHttpSender } from "./http";
export { createTwilioSender } from "./twilio";
export type { SmsMessage, SmsResult, SmsSender } from "./types";

/** The configured SMS sender, or null when SMS_PROVIDER is "none" (or its settings are incomplete). */
export function smsSenderFromEnv(env: SmsEnv, fetch?: FetchLike): SmsSender | null {
  if (env.SMS_PROVIDER === "twilio") {
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) return null;
    return createTwilioSender({
      accountSid: env.TWILIO_ACCOUNT_SID,
      authToken: env.TWILIO_AUTH_TOKEN,
      from: env.TWILIO_FROM,
      messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
      fetch: fetch ?? createSafeFetch({ allowPrivate: false }),
    });
  }
  if (env.SMS_PROVIDER === "http") {
    if (!env.SMS_HTTP_URL || !env.SMS_HTTP_TOKEN) return null;
    return createHttpSender({
      url: env.SMS_HTTP_URL,
      token: env.SMS_HTTP_TOKEN,
      from: env.SMS_HTTP_FROM,
      // The URL is the admin's choice, so it goes through the guarded fetch.
      fetch: fetch ?? createSafeFetch({ allowPrivate: env.WEBHOOK_ALLOW_PRIVATE }),
    });
  }
  return null;
}
