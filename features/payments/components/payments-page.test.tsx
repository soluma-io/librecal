import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShellProvider } from "@/components/shell/shell-provider";
import commonEn from "@/messages/en/common.json";
import paymentsDe from "@/messages/de/payments.json";
import paymentsEn from "@/messages/en/payments.json";
import shellEn from "@/messages/en/shell.json";
import uiEn from "@/messages/en/ui.json";
import type { PaymentSettingsView } from "../server/config";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, refresh: () => {} }) }));
vi.mock("../server/actions", () => ({ savePaymentKeysAction: async () => ({ status: "idle" }), disconnectPaymentsAction: async () => ({ status: "idle" }) }));

const { PaymentKeysSheet, PaymentsPage } = await import("./payments-page");

const URL = "https://cal.test/api/payments/stripe/webhook";
const none: PaymentSettingsView = { source: null, mode: null, secretKeyHint: null, webhookSecretHint: null };
const html = (view: PaymentSettingsView, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ payments: locale === "en" ? paymentsEn : paymentsDe, common: commonEn, ui: uiEn, shell: shellEn }}>
      <ShellProvider>
        <PaymentsPage view={view} webhookUrl={URL} />
      </ShellProvider>
    </NextIntlClientProvider>,
  );

describe("Settings > Payments (PAY-001)", () => {
  it("shows a fresh instance as not connected, with Connect Stripe, the endpoint and its five events", () => {
    const out = html(none);
    expect(out).toContain(">Payments</h1>");
    expect(out).toContain(">Not connected<");
    expect(out).not.toContain("Test mode");
    expect(out).toContain(">Connect Stripe</a>");
    expect(out).not.toContain("Disconnect");
    expect(out).toContain(`value="${URL}"`);
    expect(out).toContain("checkout.session.async_payment_failed");
    expect(out).toContain("Use test keys (sk_test_…) to try it");
  });

  it("shows saved test keys by their ends only, with Change keys and Disconnect", () => {
    const out = html({ source: "settings", mode: "test", secretKeyHint: "…1234", webhookSecretHint: "…5678" });
    expect(out).toContain(">Connected<");
    expect(out).toContain(">Test mode<");
    expect(out).toContain('value="…1234"');
    expect(out).toContain('value="…5678"');
    expect(out).toContain(">Change keys</a>");
    expect(out).toContain("Disconnect");
  });

  it("shows keys from the environment read-only: Live, where they come from, nothing to change", () => {
    const out = html({ source: "env", mode: "live", secretKeyHint: "…abcd", webhookSecretHint: "…efgh" });
    expect(out).toContain(">Live<");
    expect(out).toContain('value="Set in the server environment (STRIPE_SECRET_KEY)"');
    expect(out).not.toContain("…abcd");
    expect(out).not.toContain("Change keys");
    expect(out).not.toContain("Disconnect");
    expect(html({ source: "env", mode: "live", secretKeyHint: null, webhookSecretHint: null }, "de")).toContain(">Zahlungen</h1>");
  });

  it("asks for both secrets as hidden fields, with Save in the sheet's footer", () => {
    const out = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ payments: paymentsEn, common: commonEn, ui: uiEn, shell: shellEn }}>
        <PaymentKeysSheet connected={false} />
      </NextIntlClientProvider>,
    );
    expect(out).toMatch(/<label for="stripe-secret-key"[^>]*>Secret key<\/label><input[^>]*type="password"/);
    expect(out).toMatch(/<label for="stripe-webhook-secret"[^>]*>Webhook signing secret<\/label><input[^>]*type="password"/);
    expect(out).toMatch(/data-shell="sheet-foot".*>Save<kbd/);
  });
});
