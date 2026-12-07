import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import deUi from "@/messages/de/ui.json";
import enUi from "@/messages/en/ui.json";

// The hamburger needs the shell around it; it plays no part here.
vi.mock("@/components/shell/menu-button", () => ({ MenuButton: () => null }));

const { headerFor, PageHeader } = await import("./page-header");

const render = (node: ReactNode, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={{ ui: locale === "en" ? enUi : deUi }}>
      {node}
    </NextIntlClientProvider>,
  );

const back = (html: string) => html.match(/<a [^>]*aria-label="(?:Back to|Zurück zu)[^"]*"[^>]*>/)?.[0];

describe("PageHeader", () => {
  it("gives a phone a back arrow to the last level that is a page", () => {
    const html = render(
      <PageHeader
        icon="teams"
        title="Administration"
        crumbs={[{ label: "Teams", href: "/admin/teams" }, { label: "Support", href: "/teams/t1?tab=schedules" }, { label: "Office hours" }]}
      />,
    );
    const link = back(html);
    expect(link).toContain('href="/teams/t1?tab=schedules"');
    expect(link).toContain('aria-label="Back to Support"');
    expect(link).toContain("medium:hidden");
    // From 600 px up the path itself is shown, and the arrow is not.
    expect(html).toContain('<a href="/admin/teams">Teams</a>');
  });

  it("reads in German", () => {
    const html = render(<PageHeader title="Teams" crumbs={[{ label: "Support", href: "/teams/t1" }, { label: "30 Min" }]} />, "de");
    expect(back(html)).toContain('href="/teams/t1"');
    expect(html).not.toContain("Back to");
  });

  it("links the place's name back to its list, and on a phone the arrow goes there", () => {
    const html = render(<PageHeader icon="event-types" title="Event types" titleHref="/event-types" crumbs={[{ label: "Intro call" }]} />);
    expect(back(html)).toContain('href="/event-types"');
    expect(back(html)).toContain('aria-label="Back to Event types"');
    expect(html).toMatch(/<h1[^>]*><a [^>]*href="\/event-types"[^>]*>Event types<\/a><\/h1>/);
  });

  it("builds that link from a place that has an address", () => {
    expect(headerFor({ icon: "event-types", title: "Routing forms", href: "/routing-forms", crumbs: [] }, "Intake")).toEqual({
      icon: "event-types", title: "Routing forms", titleHref: "/routing-forms", crumbs: [{ label: "Intake" }],
    });
  });

  it("has no arrow without a level to go back to", () => {
    expect(back(render(<PageHeader icon="availability" title="Working hours" />))).toBeUndefined();
    expect(back(render(<PageHeader title="Teams" crumbs={[{ label: "Support" }]} />))).toBeUndefined();
  });

  it("draws levels that share a name, each once", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const html = render(<PageHeader title="Teams" crumbs={[{ label: "Support", href: "/teams/t1?tab=schedules" }, { label: "Support" }]} />);
    expect(html.match(/>Support</g)).toHaveLength(2);
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it("on a path, leads through it to the page's own name as the title, with no icon", () => {
    const html = render(
      <PageHeader
        title="Office hours"
        path={[{ label: "Administration" }, { label: "Teams", href: "/admin/teams" }, { label: "Support", href: "/teams/t1?tab=schedules" }]}
      />,
    );
    expect(html).not.toContain("data-icon=");
    expect(html).toMatch(/<nav aria-label="Path" class="hidden[^"]*medium:flex[^"]*">.*Administration.*Teams.*Support.*<\/nav><h1[^>]*>Office hours<\/h1>/);
    expect(back(html)).toContain('href="/teams/t1?tab=schedules"');
  });
});

describe("headerFor", () => {
  it("puts the item after a panel place's name", () => {
    expect(headerFor({ icon: "event-types", title: "Routing forms", crumbs: [] }, "Qualify")).toEqual({
      icon: "event-types",
      title: "Routing forms",
      crumbs: [{ label: "Qualify" }],
    });
  });

  it("makes the item the title at the end of a path", () => {
    const path = [{ label: "Teams" }, { label: "Support", href: "/teams/t1?tab=routing-forms" }];
    expect(headerFor({ path }, "Qualify")).toEqual({ path, title: "Qualify" });
  });
});
