import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

// The host-side action files; `public-actions.ts` belongs to the public booking area.
describe("dashboard booking messages", () => {
  it("catalogs the server text of the host-side actions", () =>
    expectServerTextCataloged(
      [
        "features/bookings/server/host-actions.ts",
        "features/bookings/server/decision-actions.ts",
        "features/bookings/server/host-booking-actions.ts",
        "features/bookings/server/bulk-actions.ts",
        "features/bookings/server/edit-actions.ts",
        "features/bookings/server/reassign-actions.ts",
      ],
      "bookings",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("bookings"));
});
