import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShellProvider } from "@/components/shell/shell-provider";
import { MESSAGES } from "@/lib/i18n/messages";
import { WebhookPage } from "./webhook-page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/settings/integrations/webhooks/new",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../server/actions", () => ({
  saveWebhookAction: vi.fn(),
  deleteWebhookAction: vi.fn(),
  rollSecretAction: vi.fn(),
  pingWebhookAction: vi.fn(),
}));

const html = (node: ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={MESSAGES.en}>
      <ShellProvider>{node}</ShellProvider>
    </NextIntlClientProvider>,
  );
const choices = { teams: [{ id: "t1", name: "Sales" }], people: [], eventTypes: [] };
const save = (out: string) => out.match(/<button[^>]*form="webhook-form"[^>]*>/)?.[0] ?? "";

describe("WebhookPage", () => {
  it("starts a new webhook with no scope, Save disabled and Active on", () => {
    const out = html(<WebhookPage hook={null} choices={choices} allowPrivate={false} />);
    expect(out).toContain('name="scope" value=""');
    expect(save(out)).toContain('disabled=""');
    expect(out).toContain('name="active" value="true"');
    expect(out).toMatch(/role="switch"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="switch"/);
    expect(out).toContain('href="/settings/integrations"');
  });

  it("opens a saved webhook with its scope picked and its delivery log and Delete below", () => {
    const out = html(
      <WebhookPage
        hook={{
          id: "w1",
          url: "https://example.com/hook",
          triggers: ["BOOKING_CREATED"],
          active: false,
          scope: { kind: "team", teamId: "t1", teamName: "Sales" },
        }}
        choices={choices}
        allowPrivate={false}
        deliveries={<div data-testid="log" />}
      />,
    );
    expect(out).toContain('name="scope" value="team:t1"');
    expect(out).toContain('name="active" value="false"');
    expect(save(out)).toContain('disabled=""');
    expect(out.indexOf('data-testid="log"')).toBeLessThan(out.lastIndexOf("Delete"));
  });
});
