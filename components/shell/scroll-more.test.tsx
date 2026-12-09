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

  it("lies over its edge of the row's frame, not in the row, over a fade into the background", () => {
    // Out of the row's flow: it never changes how far the row scrolls, and it covers the row's padding.
    const end = renderToStaticMarkup(<ScrollMore edge="end" scroller={ref} />);
    expect(end).toContain('data-scroll-more="end"');
    expect(end).toMatch(/class="absolute inset-y-0 right-0 [^"]*bg-linear-to-r from-transparent to-background/);
    const start = renderToStaticMarkup(<ScrollMore edge="start" scroller={ref} />);
    expect(start).toMatch(/class="absolute inset-y-0 left-0 [^"]*bg-linear-to-l/);
  });

  it("is out of the keyboard's way and silent to a screen reader: the tabs themselves are all there", () => {
    const out = renderToStaticMarkup(<ScrollMore edge="end" scroller={ref} />);
    expect(out).toMatch(/^<button type="button" tabindex="-1" aria-hidden="true"/);
  });
});
