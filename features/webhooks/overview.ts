import { addDays, formatDate, localDateOf } from "@/lib/availability/tz";
import { type FormatPrefs, formatTime } from "@/lib/format";
import { translator } from "@/lib/i18n/translator";
import type { Locale } from "@/lib/i18n/config";

/**
 * Pure helpers for the webhooks page (API-001, API-003): a subscription's health from its latest
 * deliveries, and the texts of the delivery log (response, attempts, relative times).
 */

/** The messages of `automation.webhooks.text`; pass `getTranslations("automation.webhooks.text")` or `sayIn(locale)`. */
export type TextKey =
  | "justNow" | "minutesAgo" | "hoursAgo" | "daysAgo"
  | "deliveryQueued" | "noDeliveries" | "lastDelivery" | "lastStreak" | "lastFailed"
  | "responseOk" | "responseError" | "responseNone" | "responsePending" | "responseBare"
  | "attemptQueued" | "attemptRetrying" | "attemptGaveUp" | "attemptNotRetried"
  | "yesterday" | "dateTime" | "never" | "queued" | "lastResponse" | "noResponseLower"
  | "scopeTeam" | "scopeMine";
export type Say = (key: TextKey, values?: Record<string, string | number>) => string;

/** The words in one language, for code outside React (tests, the English default). */
export function sayIn(locale: Locale): Say {
  const t = translator(locale, "automation");
  return (key, values) => t(`webhooks.text.${key}`, values);
}

export type DeliveryStatus = "pending" | "success" | "failed";

export type DeliveryFacts = {
  status: DeliveryStatus;
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  createdAt: Date;
};

export type Health = "active" | "failing" | "paused";

/** A delivery that has been tried and did not succeed (finally failed, or waiting for a retry). */
const unsuccessful = (d: DeliveryFacts): boolean => d.status === "failed" || (d.status === "pending" && d.attempts > 0 && d.error !== null);
/** Deliveries whose outcome says something about the endpoint (not merely queued). */
const settled = (d: DeliveryFacts): boolean => d.status !== "pending" || d.attempts > 0;

/** Paused when inactive, failing when the latest tried delivery did not succeed, else active. */
export function webhookHealth(active: boolean, recent: readonly DeliveryFacts[]): Health {
  if (!active) return "paused";
  const latest = recent.find(settled);
  return latest && unsuccessful(latest) ? "failing" : "active";
}

const MINUTE = 60_000;

/** "just now", "4 min ago", "3 h ago", "2 d ago". */
export function timeAgo(at: number, now: number, say: Say): string {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE);
  if (minutes < 1) return say("justNow");
  if (minutes < 60) return say("minutesAgo", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return say("hoursAgo", { hours });
  return say("daysAgo", { days: Math.floor(hours / 24) });
}

/** The header line of a webhook card: the latest delivery, or the current failure streak. */
export function lastDeliveryText(recent: readonly DeliveryFacts[], now: number, say: Say): string {
  const tried = recent.filter(settled);
  const latest = tried[0];
  if (!latest) return recent.length > 0 ? say("deliveryQueued") : say("noDeliveries");
  const code = latest.responseStatus === null ? "" : ` · ${latest.responseStatus}`;
  const ago = timeAgo(latest.createdAt.getTime(), now, say);
  if (!unsuccessful(latest)) return say("lastDelivery", { ago, code });
  const streak = tried.findIndex((d) => !unsuccessful(d));
  const failed = streak === -1 ? tried.length : streak;
  return failed > 1 ? say("lastStreak", { count: failed, code }) : say("lastFailed", { ago, code });
}

/** `short` is what the log cell shows: the status code when there is one, else the label. */
export type ResponsePill = { label: string; short: string; tone: "success" | "danger" | "muted" };

/** "200 OK", "500 Error", "No response" or "Pending". */
export function responsePill(d: Pick<DeliveryFacts, "status" | "responseStatus" | "attempts">, say: Say): ResponsePill {
  if (d.responseStatus !== null) {
    const ok = d.responseStatus >= 200 && d.responseStatus < 300;
    const status = d.responseStatus;
    return { label: say(ok ? "responseOk" : "responseError", { status }), short: String(status), tone: ok ? "success" : "danger" };
  }
  if (d.status === "pending" && d.attempts === 0) {
    const label = say("responsePending");
    return { label, short: label, tone: "muted" };
  }
  if (d.status === "success") {
    const label = say("responseBare");
    return { label, short: label, tone: "success" };
  }
  const label = say("responseNone");
  return { label, short: label, tone: "danger" };
}

/** "1", "3 of 11 · retrying", "11 of 11 · gave up", "1 · not retried". */
export function attemptText(d: Pick<DeliveryFacts, "status" | "attempts" | "error">, maxAttempts: number, say: Say): string {
  const values = { attempts: d.attempts, max: maxAttempts };
  if (d.status === "success") return String(d.attempts);
  if (d.status === "pending") return d.attempts === 0 ? say("attemptQueued") : say("attemptRetrying", values);
  return d.attempts >= maxAttempts ? say("attemptGaveUp", values) : say("attemptNotRetried", values);
}

/** Share of settled deliveries that succeeded, as a whole percentage; null when nothing settled. */
export function deliveredPercent(counts: { success: number; failed: number }): number | null {
  const total = counts.success + counts.failed;
  if (total === 0) return null;
  return Math.floor((counts.success / total) * 100);
}

/** Host of an endpoint URL for compact tables. */
export function endpointHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** "21:26" today, "Yesterday 19:02", else "27 Sep 16:15", in the viewer's time zone. */
export function deliveryWhen(at: number, now: number, prefs: FormatPrefs, say: Say): string {
  const day = formatDate(localDateOf(at, prefs.timeZone));
  const today = localDateOf(now, prefs.timeZone);
  const time = formatTime(at, prefs);
  if (day === formatDate(today)) return time;
  if (day === formatDate(addDays(today, -1))) return say("yesterday", { time });
  return say("dateTime", { date: new Intl.DateTimeFormat(prefs.locale, { timeZone: prefs.timeZone, day: "numeric", month: "short" }).format(at), time });
}

/** One delivery log row, with every text formatted on the server (no locale/time work in the browser). */
export type DeliveryRow = {
  id: string;
  when: string;
  whenIso: string;
  trigger: string;
  endpoint: string;
  response: ResponsePill;
  duration: string;
  attempt: string;
  failed: boolean;
  /** Finally failed: the manual retry (API-003) applies. */
  retryable: boolean;
};

export function deliveryRow(
  d: DeliveryFacts & { id: string; url: string; trigger: string; latencyMs: number | null },
  ctx: { now: number; prefs: FormatPrefs; maxAttempts: number },
  say: Say,
): DeliveryRow {
  return {
    id: d.id,
    when: deliveryWhen(d.createdAt.getTime(), ctx.now, ctx.prefs, say),
    whenIso: d.createdAt.toISOString(),
    trigger: d.trigger,
    endpoint: endpointHost(d.url),
    response: responsePill(d, say),
    duration: d.latencyMs === null ? "—" : new Intl.NumberFormat(ctx.prefs.locale, { style: "unit", unit: "millisecond", unitDisplay: "short" }).format(d.latencyMs),
    attempt: attemptText(d, ctx.maxAttempts, say),
    failed: d.status === "failed" || (d.status === "pending" && d.error !== null),
    retryable: d.status === "failed",
  };
}
