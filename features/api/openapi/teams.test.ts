import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { createInvitationBody, fragment, invitationResponse, memberResponse, teamResponse } from "./teams";
import { memberPatchBody } from "@/features/api/server/teams";

type Op = { description: string; parameters?: { name: string; in: string; required: boolean }[]; responses: Record<string, { description: string }>; requestBody?: { content: { "application/json": { schema: { properties: Record<string, unknown> } } } } };
type Doc = { paths: Record<string, Record<string, Op>>; components: { securitySchemes: { bearerAuth: { description: string } } } };

describe("teams OpenAPI fragment", () => {
  const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" }) as Doc;

  it("builds into a valid document with every route", () => {
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys(doc.paths)).toEqual([
      "/api/v1/teams",
      "/api/v1/teams/{id}",
      "/api/v1/teams/{id}/memberships",
      "/api/v1/teams/{id}/memberships/{userId}",
      "/api/v1/teams/{id}/invitations",
      "/api/v1/teams/{id}/invitations/{invitationId}",
    ]);
  });

  it("describes a team, a member and an invitation with the manager flag and no role", () => {
    expect(teamResponse.safeParse({ id: "t1", name: "Acme", slug: "acme", logoUrl: null, brandColor: null, isPrivate: false, bookingLimits: {}, durationLimits: {}, isManager: true }).success).toBe(true);
    expect(memberResponse.safeParse({ userId: "u1", name: "Ada", email: "ada@example.com", username: "ada", isManager: false }).success).toBe(true);
    expect(invitationResponse.safeParse({ id: "i1", email: "eve@example.com", invitedBy: "u1", expiresAt: "2026-10-15T08:00:00.000Z", createdAt: "2026-10-01T08:00:00.000Z" }).success).toBe(true);
    for (const schema of [teamResponse, memberResponse, invitationResponse]) expect(Object.keys(schema.shape)).not.toContain("role");
    expect(memberPatchBody.safeParse({ isManager: true }).success).toBe(true);
    expect(memberPatchBody.safeParse({ role: "admin" }).success).toBe(false);
    expect(createInvitationBody.safeParse({ email: "eve@example.com" }).success).toBe(true);
    expect(createInvitationBody.safeParse({ email: "eve@example.com", role: "member" }).success).toBe(false);
  });

  it("names no removed scope, and says that admin-only operations refuse an app", () => {
    const ops = Object.values(doc.paths).flatMap((byMethod) => Object.values(byMethod));
    for (const op of ops) expect(op.description).not.toMatch(/teams:write|webhooks:/);
    for (const [path, method] of [["/api/v1/teams", "post"], ["/api/v1/teams/{id}", "delete"], ["/api/v1/teams/{id}/memberships/{userId}", "patch"], ["/api/v1/teams/{id}/invitations", "post"]] as const) {
      expect(doc.paths[path][method].description).toContain("never acts with admin rights");
    }
  });

  it("documents the app secret, the LibreCal-Act-As header and what authentication answers", () => {
    expect(doc.components.securitySchemes.bearerAuth.description).toContain("lc_app_");
    expect(doc.components.securitySchemes.bearerAuth.description).toContain("LibreCal-Act-As");
    const get = doc.paths["/api/v1/teams"].get;
    expect(get.parameters?.find((p) => p.name === "LibreCal-Act-As")).toMatchObject({ in: "header", required: true });
    expect(get.responses["400"].description).toContain("act_as_required");
    expect(get.responses["401"].description).toContain("revoked");
    expect(get.responses["403"].description).toContain("not_in_app_audience");
  });
});
