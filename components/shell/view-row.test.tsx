import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "@/messages/en/ui.json";
import { fitCount, splitTabs } from "./use-tab-fit";
import { ViewChips, ViewRow, ViewTabs } from "./view-row";

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={{ ui: en }}>
      {node}
    </NextIntlClientProvider>,
  );

const tabs = [
  { label: "Upcoming", href: "/b", count: 3, current: true, icon: <svg data-icon="up" /> },
  { label: "Unconfirmed", href: "/b?tab=unconfirmed", count: 0, current: false },
  { label: "Past", href: "/b?tab=past", current: false },
];

describe("ViewTabs", () => {
  it("lists the tabs as links in order, the current one marked", () => {
    const out = html(<ViewTabs label="Views" tabs={tabs} />);
    expect(out).toContain('aria-label="Views"');
    expect(out.indexOf("Upcoming")).toBeLessThan(out.indexOf("Unconfirmed"));
    expect(out).toMatch(/<a [^>]*aria-current="page"[^>]*href="\/b"|<a [^>]*href="\/b"[^>]*aria-current="page"/);
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toContain("aria-[current=page]:shadow-[inset_0_-1px_0_var(--foreground)]");
  });

  it("shows the icon and a count only when it is above zero", () => {
    const out = html(<ViewTabs label="Views" tabs={tabs} />);
    expect(out).toContain('data-icon="up"');
    expect(out).toContain('tabular-nums">3<');
    expect(out).not.toContain('tabular-nums">0<');
  });

  it("draws nothing for a single tab", () => {
    expect(html(<ViewTabs label="Views" tabs={tabs.slice(0, 1)} />)).toBe("");
  });
});

describe("ViewRow", () => {
  it("renders the tabs and any node in the end slot", () => {
    const out = html(
      <ViewRow end={<button>Filter</button>}>
        <ViewTabs label="Views" tabs={tabs} />
      </ViewRow>,
    );
    expect(out).toContain('data-shell="view-row"');
    expect(out).toContain("<button>Filter</button>");
    expect(out.indexOf("Upcoming")).toBeLessThan(out.indexOf("Filter"));
  });

  it("has no end slot when none is given", () => {
    expect(html(<ViewRow />)).not.toContain("view-row-end");
  });
});

describe("ViewChips", () => {
  it("draws nothing without chips", () => {
    expect(html(<ViewChips chips={[]} clearAllHref="/b" />)).toBe("");
  });

  it("reads Name: value with an X that clears it, then Clear all", () => {
    const out = html(<ViewChips chips={[{ id: "team", name: "Team", value: "Sales", clearHref: "/b?x=1" }]} clearAllHref="/b" />);
    expect(out).toContain("Team:");
    expect(out).toContain("Sales");
    expect(out).toMatch(/<a aria-label="Clear Team"[^>]*href="\/b\?x=1"/);
    expect(out).toMatch(/<a [^>]*href="\/b">Clear all</);
  });
});

describe("fold", () => {
  it("keeps every tab when they fit", () => {
    expect(fitCount([60, 60, 60], 200, 96)).toBe(3);
  });

  it("folds what does not fit beside the More button, keeping at least one", () => {
    expect(fitCount([100, 100, 100], 250, 96)).toBe(1);
    expect(fitCount([100, 100, 100], 10, 96)).toBe(1);
  });

  it("keeps the picked tab in the last visible place", () => {
    const items = ["a", "b", "c", "d"];
    expect(splitTabs(items, 2, 3)).toEqual({ shown: ["a", "d"], folded: ["b", "c"] });
    expect(splitTabs(items, 2, 0)).toEqual({ shown: ["a", "b"], folded: ["c", "d"] });
    expect(splitTabs(items, 4, 3).folded).toEqual([]);
  });
});
