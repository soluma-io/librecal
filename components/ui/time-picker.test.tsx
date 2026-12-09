import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import enUi from "@/messages/en/ui.json";
import { TimePicker } from "./time-picker";

const render = (value: string, hour12 = false) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={{ ui: enUi }}>
      <TimePicker aria-label="Start" value={value} hour12={hour12} onValueChange={() => {}} />
    </NextIntlClientProvider>,
  );

describe("TimePicker", () => {
  it("shows its time in the server's HTML, so the field is never empty before the page is interactive", () => {
    expect(render("09:00")).toMatch(/<button[^>]*aria-label="Start"[^>]*>[^]*09:00[^]*<\/button>/);
    expect(render("17:30", true)).toContain("5:30");
  });

  it("shows the placeholder with no time", () => {
    expect(render("")).not.toMatch(/\d\d:\d\d/);
  });
});
