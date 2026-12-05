import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { fragment, invitationResponse, memberResponse, teamResponse } from "./teams";

describe("teams OpenAPI fragment", () => {
  it("builds into a valid document with every route", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths)).toEqual([
      "/api/v1/teams",
      "/api/v1/teams/{id}",
      "/api/v1/teams/{id}/memberships",
      "/api/v1/teams/{id}/memberships/{userId}",
      "/api/v1/teams/{id}/invitations",
      "/api/v1/teams/{id}/invitations/{invitationId}",
    ]);
  });

  it("describes a team, a member and an invitation as the services return them", () => {
    expect(teamResponse.safeParse({ id: "t1", name: "Acme", slug: "acme", logoUrl: null, brandColor: null, isPrivate: false, bookingLimits: {}, durationLimits: {}, role: "owner" }).success).toBe(true);
    expect(memberResponse.safeParse({ userId: "u1", name: "Ada", email: "ada@example.com", username: "ada", role: "admin" }).success).toBe(true);
    expect(invitationResponse.safeParse({ id: "i1", email: "eve@example.com", role: "member", invitedBy: "u1", expiresAt: "2026-10-15T08:00:00.000Z", createdAt: "2026-10-01T08:00:00.000Z" }).success).toBe(true);
  });
});
