import type { Env } from "@/lib/env";

export type SmsMessage = { to: string; body: string };

export type SmsResult =
  | { ok: true; providerId: string }
  | { ok: false; permanent: boolean; optedOut: boolean; error: string };

export type SmsSender = { readonly provider: "twilio" | "http"; send(message: SmsMessage): Promise<SmsResult> };

export type SmsEnv = Pick<
  Env,
  | "SMS_PROVIDER"
  | "TWILIO_ACCOUNT_SID"
  | "TWILIO_AUTH_TOKEN"
  | "TWILIO_FROM"
  | "TWILIO_MESSAGING_SERVICE_SID"
  | "SMS_HTTP_URL"
  | "SMS_HTTP_TOKEN"
  | "SMS_HTTP_FROM"
  | "WEBHOOK_ALLOW_PRIVATE"
>;
