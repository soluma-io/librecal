import { webhookEnvelopeSchema, type WebhookEnvelope } from "./payload";

/**
 * Custom payload templates (API-014). `{{path.to.field}}` is a dotted path into the delivery's
 * envelope. Values are escaped for use inside a JSON string, so a booker named `Ann "A" Lee`
 * cannot break the body. Paths resolve with `Object.hasOwn` only: no prototype access.
 */

export const MAX_TEMPLATE_LENGTH = 10_000;

const PLACEHOLDER = /\{\{\s*([^{}\s]*)\s*\}\}/g;

function resolve(root: unknown, path: string): unknown {
  let current = root;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null || !Object.hasOwn(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** JSON string escaping without the surrounding quotes. */
const escapeJson = (text: string): string => JSON.stringify(text).slice(1, -1);

function textOf(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return escapeJson(value);
  if (typeof value === "object" && value !== null) return escapeJson(JSON.stringify(value));
  return escapeJson(String(value));
}

export function renderPayloadTemplate(template: string, envelope: WebhookEnvelope): string {
  return template.replace(PLACEHOLDER, (_match, path: string) => textOf(path ? resolve(envelope, path) : undefined));
}

/** A fixed booking envelope to test templates against (also what the settings form can preview). */
export const SAMPLE_ENVELOPE: WebhookEnvelope = webhookEnvelopeSchema.parse({
  version: 1,
  id: "sample-delivery",
  trigger: "BOOKING_CREATED",
  createdAt: "2026-10-05T09:00:00.000Z",
  payload: {
    booking: {
      uid: "sample-uid",
      title: "Intro call",
      status: "accepted",
      start: "2026-10-05T10:00:00.000Z",
      end: "2026-10-05T10:30:00.000Z",
      timeZone: "UTC",
      location: { kind: "link", value: "https://meet.example.com/sample" },
      responses: { company: "Acme" },
      utm: null,
      noShow: { host: false },
      eventType: { id: "et-sample", slug: "intro", title: "Intro call" },
      organizer: { name: "Ada Host", email: "ada@example.com", timeZone: "UTC", username: "ada" },
      attendees: [{ name: "Grace Guest", email: "grace@example.com", timeZone: "UTC", locale: "en", noShow: false, isGuest: false }],
    },
  },
});

export function checkPayloadTemplate(template: string): { ok: true } | { ok: false; message: string } {
  if (template.length > MAX_TEMPLATE_LENGTH) return { ok: false, message: `Use at most ${MAX_TEMPLATE_LENGTH} characters` };
  try {
    JSON.parse(renderPayloadTemplate(template, SAMPLE_ENVELOPE));
    return { ok: true };
  } catch {
    return { ok: false, message: "The template does not render valid JSON. Put placeholders for text inside quotes." };
  }
}
