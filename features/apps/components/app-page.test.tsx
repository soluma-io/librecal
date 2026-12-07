import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShellProvider } from "@/components/shell/shell-provider";
import { API_SCOPES } from "@/lib/api/keys";
import { MESSAGES } from "@/lib/i18n/messages";
import { AppPage, type AppPageData } from "./app-page";
import { InstallAppPage } from "./install-app-page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/integrations/apps/a1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../server/actions", () => ({
  installAppAction: vi.fn(),
  rotateAppSecretAction: vi.fn(),
  revokeAppAction: vi.fn(),
}));

const html = (node: ReactNode, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
      <ShellProvider>{node}</ShellProvider>
    </NextIntlClientProvider>,
  );

const data: AppPageData = {
  app: {
    id: "a1",
    name: "Mail Relay",
    scopes: ["profile:read", "bookings:read"],
    installedOn: "1 Dec 2026",
    revokedOn: null,
  },
  people: [{ userId: "u1", name: "Ana Ruiz", email: "ana@example.com", lastUsed: "7 Dec 2026, 09:12" }],
  writes: [
    {
      id: "r1",
      at: "7 Dec 2026, 09:13",
      atIso: "2026-12-07T09:13:00.000Z",
      name: "Ana Ruiz",
      method: "POST",
      path: "/api/v1/bookings/x/cancel",
      status: 200,
    },
  ],
  shown: 100,
};

/** Where each text first shows in the page. */
const at = (out: string, text: string) => {
  const i = out.indexOf(text);
  expect(i, text).toBeGreaterThan(-1);
  return i;
};

describe("AppPage", () => {
  it("names the place: Administration / Integrations / the app, its name centred", () => {
    const out = html(<AppPage {...data} />);
    expect(out).toMatch(
      /<nav aria-label="[^"]*"[^>]*>[\s\S]*Administration[\s\S]*href="\/admin\/integrations\?tab=apps"[^>]*>Integrations<[\s\S]*aria-current="page"[^>]*>Mail Relay</,
    );
    expect(out).toMatch(/<h1[^>]*>Mail Relay<\/h1>/);
  });

  it("stacks name, scopes, per-person last use, recent writes, then Rotate secret and, last in red, Revoke", () => {
    const out = html(<AppPage {...data} />);
    const order = [
      "Installed on 1 Dec 2026.",
      "profile:read",
      "See your bookings and who booked them",
      "ana@example.com",
      "7 Dec 2026, 09:12",
      "The latest 100 changes",
      "/api/v1/bookings/x/cancel",
      "Rotate secret",
      "Revoke",
    ].map((text) => at(out, text));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    const revoke = out.slice(
      out.lastIndexOf("<button", at(out, 'data-testid="revoke-app"')),
      at(out, 'data-testid="revoke-app"'),
    );
    expect(revoke).toContain("text-destructive");
    expect(out.indexOf("Revoke", at(out, 'data-testid="revoke-app"'))).toBe(out.lastIndexOf("Revoke"));
  });

  it("says so when nobody has been acted for and nothing was written", () => {
    const out = html(<AppPage {...data} people={[]} writes={[]} />);
    expect(out).toContain("It has not acted for anyone yet.");
    expect(out).toContain("No writes yet.");
  });

  it("shows a revoked app without Rotate or Revoke", () => {
    const out = html(<AppPage {...data} app={{ ...data.app, revokedOn: "6 Dec 2026" }} />);
    expect(out).toContain("Revoked on 6 Dec 2026.");
    expect(out).not.toContain("Rotate secret");
    expect(out).not.toContain('data-testid="revoke-app"');
  });

  it("speaks German", () => {
    const out = html(<AppPage {...data} />, "de");
    expect(out).toContain("Geheimnis erneuern");
    expect(out).toContain("Widerrufen");
    expect(out).toContain("Verwaltung");
  });

  it("confirms a rotation with the words the app's admin needs", () => {
    expect(MESSAGES.en.integrations.app.rotateBody).toBe(
      "The app stops working until its new secret is entered where it is configured.",
    );
  });
});

describe("InstallAppPage", () => {
  it("offers every scope with none ticked, and Install disabled until one is", () => {
    const out = html(<InstallAppPage scopes={API_SCOPES} />);
    for (const scope of API_SCOPES) expect(out).toContain(`>${scope}<`);
    expect(out).not.toMatch(/data-state="checked"|aria-checked="true"/);
    expect(out).toMatch(/<button[^>]*type="submit"[^>]*form="install-app-form"[^>]*disabled=""/);
    expect(out).toContain('href="/admin/integrations?tab=apps"');
  });
});
