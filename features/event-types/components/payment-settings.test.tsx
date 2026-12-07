import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import eventTypesDe from "@/messages/de/event-types.json";
import eventTypesEn from "@/messages/en/event-types.json";
import { DEFAULT_EVENT_TYPE, type EventTypeFormInput } from "../schemas";
import { PaymentSettings, pricePattern } from "./payment-settings";

/** The price field's pattern as the browser applies it: the whole value must match. */
const accepts = (currency: string, text: string) => new RegExp(`^(?:${pricePattern(currency)})$`, "v").test(text);

describe("the price field (PAY-002)", () => {
  it("takes whole units or up to the currency's decimals, after a point or a comma", () => {
    for (const text of ["50", "50.5", "50.00", "50,00"]) expect(accepts("EUR", text)).toBe(true);
    for (const text of ["50.001", "€50", "-5", "", "5 0", "50."]) expect(accepts("EUR", text)).toBe(false);
  });

  it("takes only whole yen", () => {
    expect(accepts("JPY", "5000")).toBe(true);
    expect(accepts("JPY", "50.5")).toBe(false);
  });
});

/** The switch's button tag. */
const switchTag = (out: string) => out.match(/<button[^>]*role="switch"[^>]*>/)?.[0] ?? "";

const html = (form: Partial<EventTypeFormInput>, available: boolean, errors: Record<string, string> = {}, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ eventTypes: locale === "en" ? eventTypesEn : eventTypesDe }}>
      <PaymentSettings form={{ ...DEFAULT_EVENT_TYPE, ...form }} set={() => {}} errors={errors} available={available} />
    </NextIntlClientProvider>,
  );

describe("the Payment section (PAY-002, PAY-004)", () => {
  it("offers the switch, off, with no price fields for a free event type", () => {
    const out = html({}, true);
    expect(out).toContain("Require payment");
    expect(out).not.toContain('id="priceAmount"');
    expect(switchTag(out)).toContain('id="requirePayment"');
    expect(switchTag(out)).not.toContain('disabled=""');
  });

  it("disables the switch without a payment account, unless a price is set, and says where to connect one", () => {
    const off = html({}, false);
    expect(off).toContain("An administrator connects it under Settings &gt; Payments.");
    expect(switchTag(off)).toContain('disabled=""');
    const priced = html({ priceAmount: 5000, priceCurrency: "EUR" }, false);
    expect(switchTag(priced)).not.toContain('disabled=""');
  });

  it("shows the price as text, the currency and the refund rule with its two numbers", () => {
    const out = html({ priceAmount: 2550, priceCurrency: "USD", refundPolicy: { kind: "notice", hours: 48, latePercent: 25 } }, true);
    expect(out).toMatch(/id="priceAmount"[^>]*value="25.50"/);
    expect(out).toContain('aria-label="Currency"');
    expect(out).toContain("Depends on notice");
    expect(out).toMatch(/Full refund up to <input[^>]*aria-label="Hours before the start"[^>]*value="48"/);
    expect(out).toMatch(/aria-label="Percent refunded after that"[^>]*value="25"\/>% after\./);
    expect(html({ priceAmount: 2550, priceCurrency: "USD", refundPolicy: { kind: "notice", hours: 48, latePercent: 25 } }, true, {}, "de")).toContain("Volle Erstattung bis <input");
  });

  it("ties the schema's errors to their fields", () => {
    const out = html({ priceAmount: 10, priceCurrency: "EUR" }, true, { priceAmount: "The price is below the smallest amount this currency can be charged" });
    expect(out).toMatch(/id="priceAmount"[^>]*aria-invalid="true"[^>]*aria-describedby="priceAmount-error"/);
    expect(out).toContain('id="priceAmount-error"');
  });
});
