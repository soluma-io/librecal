import { describe, expect, it } from "vitest";
import { applyServerText, serverTextTable } from "@/lib/i18n/server-text";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";
import { SITE_NAMESPACES } from "@/lib/i18n/config";

// `public-actions.ts` belongs to the public booking area (its text is cataloged by that task);
// the cancel and routing-form answers this page shows are listed here by hand below.
describe("decision messages", () => {
  it("catalogs the server text of the decision actions", () =>
    expectServerTextCataloged(["features/bookings/server/decision-actions.ts", "features/bookings/server/decide.ts"], "decision"));
  it("is complete in en and de", () => expectNamespaceComplete("decision"));
});

describe("manage messages", () => {
  it("is complete in en and de", () => expectNamespaceComplete("manage"));

  it("translates what the cancel and routing-form actions answer on the public site", () => {
    const table = serverTextTable("de", SITE_NAMESPACES);
    expect(applyServerText(table, "This booking is already cancelled.")).toBe("Diese Buchung wurde bereits abgesagt.");
    expect(applyServerText(table, "Cancellation failed.")).toBe("Die Absage ist fehlgeschlagen.");
    expect(applyServerText(table, "Please give a reason for cancelling.")).toBe("Bitte geben Sie einen Grund für die Absage an.");
    expect(applyServerText(table, "This field is required")).toBe("Dieses Feld ist erforderlich");
    expect(applyServerText(table, "Please fix the highlighted fields.")).not.toBe("Please fix the highlighted fields.");
    expect(applyServerText(table, "Accepted. The invitee has been notified.")).toBe("Angenommen. Der Teilnehmer wurde benachrichtigt.");
  });
});
