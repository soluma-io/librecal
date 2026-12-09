import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WeekFigure } from "./week-figure";

describe("WeekFigure", () => {
  it("says what a count counts where its column's heading is hidden (a narrow list)", () => {
    const html = renderToStaticMarkup(<WeekFigure active value="3" label="this week" />);
    expect(html).toContain("3");
    expect(html).toMatch(/<span class="@min-\[60rem\]:hidden"> this week<\/span>/);
  });

  it("gives the reason alone when there is no count", () => {
    expect(renderToStaticMarkup(<WeekFigure active={false} value="—" label="not bookable" />)).toBe('<span data-week="true" class="tabular-nums">not bookable</span>');
  });
});
