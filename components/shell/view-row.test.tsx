import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import de from "@/messages/de/ui.json";
import en from "@/messages/en/ui.json";
import { fitCount, splitTabs } from "./use-tab-fit";
import { ViewChips, ViewRow, ViewTabs } from "./view-row";

// The fit is measured in the browser; here a test can set it to see the fold drawn.
let fitOverride: number | undefined;
vi.mock("./use-tab-fit", async (actual) => {
  const mod = await actual<typeof import("./use-tab-fit")>();
  return { ...mod, useTabFit: (...args: Parameters<typeof mod.useTabFit>) => fitOverride ?? mod.useTabFit(...args) };
});
afterEach(() => {
  fitOverride = undefined;
});

const html = (node: React.ReactNode, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={{ ui: locale === "en" ? en : de }}>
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
    expect(out).toMatch(/<span class="[^"]*text-xs[^"]*tabular-nums[^"]*">3</);
    expect(out).not.toMatch(/tabular-nums[^"]*">0</);
  });

  it("folds what does not fit into a +N More button, the picked tab kept", () => {
    fitOverride = 1;
    const out = html(<ViewTabs label="Views" tabs={tabs} />);
    expect(out).toMatch(/<button[^>]*>\+2 More<svg/);
    expect(out.match(/<a /g)).toHaveLength(1);
    const picked = html(<ViewTabs label="Views" tabs={tabs.map((x, i) => ({ ...x, current: i === 2 }))} />);
    expect(picked).toMatch(/<a [^>]*href="\/b\?tab=past"/);
    expect(picked).not.toMatch(/<a [^>]*href="\/b"/);
    expect(html(<ViewTabs label="Ansichten" tabs={tabs} />, "de")).toMatch(/<button[^>]*>\+2 weitere<svg/);
  });

  it("does not shrink beside the end slot on a phone: the row's start scrolls as one", () => {
    const out = html(
      <ViewRow end={<button>Filter</button>}>
        <ViewTabs label="Views" tabs={tabs} />
      </ViewRow>,
    );
    const nav = out.match(/<nav [^>]*class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(nav).toContain("flex-none");
    expect(nav).toContain("medium:flex-1");
    expect(nav).not.toContain("flex-1");
    const start = out.match(/data-shell="view-row-start" class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(start).toContain("overflow-x-auto");
    const end = out.match(/data-shell="view-row-end" class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(end).toContain("shrink-0");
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

  it("leaves a node in the end slot to style itself, and draws a bare string as a quiet note", () => {
    const node = html(<ViewRow end={<button>Filter</button>} />).match(/data-shell="view-row-end" class="([^"]*)"/)?.[1] ?? "";
    expect(node).not.toMatch(/text-xs|text-muted-foreground/);
    expect(html(<ViewRow end="Times in UTC" />)).toMatch(/<span class="[^"]*text-xs[^"]*text-muted-foreground[^"]*">Times in UTC</);
  });

  it("is padded 8 at the start, so the first tab's word starts 16 px in, and its end reaches the content's edge", () => {
    const out = html(<ViewRow end="Note" />);
    const row = out.match(/data-shell="view-row" class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(row).toContain("pl-2");
    expect(row).toContain("pr-4");
    expect(row.some((c) => c.startsWith("medium:p"))).toBe(false);
    // The contents stop where the page's content does (PageFrame sets --row-max: a form's column).
    expect(out).toMatch(/data-shell="view-row" class="[^"]*"><div class="[^"]*max-w-\(--row-max\)/);
  });
});

describe("ViewChips", () => {
  const chip = { id: "team", name: "Team", value: "Sales", clearHref: "/b?x=1" };

  it("draws nothing without chips", () => {
    expect(html(<ViewChips chips={[]} resetHref="/b" />)).toBe("");
  });

  it("reads Name: value with an X that clears it, then Reset at the end", () => {
    const out = html(<ViewChips chips={[chip]} resetHref="/b" />);
    expect(out).toContain("Team: Sales");
    expect(out).toMatch(/<a aria-label="Clear Team"[^>]*class="[^"]*size-5[^"]*"[^>]*href="\/b\?x=1"/);
    expect(out).toMatch(/<a [^>]*class="[^"]*ml-auto[^"]*"[^>]*href="\/b">Reset</);
    expect(html(<ViewChips chips={[chip]} resetHref="/b" />, "de")).toMatch(/href="\/b">Zurücksetzen</);
  });

  it("is a sticky 40 px line under the view row, with the board's chips", () => {
    const out = html(<ViewChips chips={[chip]} resetHref="/b" />);
    const line = out.match(/data-shell="view-chips" class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(line).toEqual(expect.arrayContaining(["sticky", "top-[calc(var(--shell-bar)+1px+var(--shell-row))]", "h-[var(--shell-row)]", "bg-background", "px-4"]));
    const chipClass = out.match(/data-shell="view-chip" class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(chipClass).toEqual(expect.arrayContaining(["h-6", "rounded-md", "bg-muted"]));
    expect(chipClass).not.toContain("rounded-full");
    expect(chipClass).not.toContain("border");
  });

  it("puts the add control after the chips and before Reset", () => {
    const out = html(<ViewChips chips={[chip]} resetHref="/b" add={<button>+ Add filter</button>} />);
    expect(out.indexOf("Sales")).toBeLessThan(out.indexOf("+ Add filter"));
    expect(out.indexOf("+ Add filter")).toBeLessThan(out.indexOf(">Reset<"));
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
