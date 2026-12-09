import { CalendarDays } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/lib/i18n/messages";
import type { SheetDismiss } from "./sheet-close";
import { ShellSheet } from "./shell-sheet";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

const dismissOf = (dismiss?: SheetDismiss) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={MESSAGES.en}>
      <ShellSheet icon={CalendarDays} title="T" closeHref="/back" footer={{ action: <button type="submit">Save</button>, dismiss }}>
        body
      </ShellSheet>
    </NextIntlClientProvider>,
  ).match(/<a[^>]*data-sheet-cancel[^>]*>([^<]*)<\/a>/)?.[1];

describe("ShellSheet footer", () => {
  it("is Cancel on a form sheet, and Close on a sheet that edits nothing", () => {
    expect(dismissOf()).toBe("Cancel");
    expect(dismissOf("close")).toBe("Close");
  });
});
