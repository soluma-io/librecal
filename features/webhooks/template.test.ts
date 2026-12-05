import { describe, expect, it } from "vitest";
import type { WebhookEnvelope } from "./payload";
import { checkPayloadTemplate, renderPayloadTemplate, SAMPLE_ENVELOPE } from "./template";

const envelope: WebhookEnvelope = SAMPLE_ENVELOPE;

function withName(name: string): WebhookEnvelope {
  const copy = structuredClone(envelope);
  if ("booking" in copy.payload) copy.payload.booking.attendees[0].name = name;
  return copy;
}

describe("renderPayloadTemplate", () => {
  it("escapes values for a JSON string", () => {
    const out = renderPayloadTemplate('{"name":"{{payload.booking.attendees.0.name}}"}', withName('Ann "A" Lee'));
    expect(JSON.parse(out)).toEqual({ name: 'Ann "A" Lee' });
  });

  it("renders unknown paths as empty", () => {
    expect(renderPayloadTemplate('{"a":"{{payload.nope.deeper}}"}', envelope)).toBe('{"a":""}');
  });

  it("does not walk the prototype chain", () => {
    expect(renderPayloadTemplate("[{{constructor.name}}][{{payload.__proto__}}][{{payload.booking.toString}}]", envelope)).toBe("[][][]");
  });

  it("renders numbers and booleans as text and objects as escaped JSON", () => {
    expect(renderPayloadTemplate("{{version}}|{{payload.booking.noShow.host}}", envelope)).toBe("1|false");
    const out = renderPayloadTemplate('{"x":"{{payload.booking.noShow}}"}', envelope);
    expect(JSON.parse(JSON.parse(out).x)).toEqual({ host: false });
  });

  it("tolerates spaces inside the braces", () => {
    expect(renderPayloadTemplate("{{ trigger }}", envelope)).toBe("BOOKING_CREATED");
  });
});

describe("checkPayloadTemplate", () => {
  it("accepts a template that renders valid JSON", () => {
    expect(checkPayloadTemplate('{"email":"{{payload.booking.attendees.0.email}}"}')).toEqual({ ok: true });
  });

  it("rejects a template that renders invalid JSON", () => {
    expect(checkPayloadTemplate('{"a": {{trigger}}').ok).toBe(false);
  });
});
