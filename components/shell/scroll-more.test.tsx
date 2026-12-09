import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScrollMore, scrollEdges } from "./scroll-more";

describe("scrollEdges", () => {
  it("names the edges that hide part of the row", () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 })).toEqual({ start: false, end: false });
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 500, clientWidth: 300 })).toEqual({ start: false, end: true });
    expect(scrollEdges({ scrollLeft: 100, scrollWidth: 500, clientWidth: 300 })).toEqual({ start: true, end: true });
    expect(scrollEdges({ scrollLeft: 200, scrollWidth: 500, clientWidth: 300 })).toEqual({ start: true, end: false });
  });

  it("takes a pixel of rounding for none", () => {
    expect(scrollEdges({ scrollLeft: 0.5, scrollWidth: 301, clientWidth: 300 })).toEqual({ start: false, end: false });
  });
});

describe("ScrollMore", () => {
  const ref = { current: null };

  it("is pinned to its edge, over a fade into the background", () => {
    const end = renderToStaticMarkup(<ScrollMore edge="end" scroller={ref} />);
    expect(end).toContain('data-scroll-more="end"');
    expect(end).toMatch(/class="[^"]*sticky right-0[^"]*bg-linear-to-r from-transparent to-background/);
    // Sticky stops at the row's padding: the arrow's solid end covers it, so no tab shows past the chevron.
    expect(end).toMatch(/after:left-full[^"]*after:bg-background/);
    const start = renderToStaticMarkup(<ScrollMore edge="start" scroller={ref} />);
    expect(start).toMatch(/class="[^"]*sticky left-0[^"]*bg-linear-to-l/);
    expect(start).toMatch(/before:right-full[^"]*before:bg-background/);
  });

  it("is out of the keyboard's way and silent to a screen reader: the tabs themselves are all there", () => {
    const out = renderToStaticMarkup(<ScrollMore edge="end" scroller={ref} />);
    expect(out).toMatch(/^<button type="button" tabindex="-1" aria-hidden="true"/);
  });
});
