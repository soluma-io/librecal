import { describe, expect, it } from "vitest";
import { applyServerText, serverTextTable } from "@/lib/i18n/server-text";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";
import { SITE_NAMESPACES } from "@/lib/i18n/config";

describe("booking messages", () => {
  it("catalogs the server text of the public booking schemas, responses and actions", () =>
    expectServerTextCataloged(
      ["features/bookings/schemas.ts", "features/bookings/responses.ts", "features/bookings/server/public-actions.ts"],
      "booking",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("booking"));

  it("translates what the booking actions answer on the public site", () => {
    const table = serverTextTable("de", SITE_NAMESPACES);
    expect(applyServerText(table, "Please fix the highlighted fields.")).not.toBe("Please fix the highlighted fields.");
  });
});
