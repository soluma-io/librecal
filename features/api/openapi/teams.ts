import { z } from "zod";
import { memberPatchBody, removeQuery } from "@/features/api/server/teams";
import { TEAM_ROLES } from "@/features/teams/roles";
import { inviteSchema, teamFormSchema } from "@/features/teams/schemas";
import type { OpenApiFragment } from "@/lib/api/openapi";

/** `/api/v1/teams`, its memberships and its invitations (API-009). The team's bookings are under Bookings. */

const role = z.enum(TEAM_ROLES);
const limits = teamFormSchema.shape.bookingLimits.unwrap();

export const createTeamBody = teamFormSchema;
export const patchTeamBody = teamFormSchema.partial().strict().describe("Only the keys sent change");
export const createInvitationBody = inviteSchema.strict();

export const teamResponse = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logoUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  isPrivate: z.boolean().describe("Only admins see who is in the team"),
  bookingLimits: limits,
  durationLimits: limits,
  role: role.describe("The caller's role in the team"),
});

export const memberResponse = z.object({ userId: z.string(), name: z.string(), email: z.string(), username: z.string().nullable(), role });

export const invitationResponse = z.object({
  id: z.string(),
  email: z.string(),
  role,
  invitedBy: z.string().nullable(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

const removedResponse = z.object({ cancelled: z.number().int(), reassigned: z.number().int() }).describe("What happened to the member's future team bookings");

const idParams = z.object({ id: z.string() });
const memberParams = idParams.extend({ userId: z.string() });
const invitationParams = idParams.extend({ invitationId: z.string() });
const readErrors = ["unauthorized", "forbidden", "not_found", "rate_limited"] as const;
const writeErrors = ["unauthorized", "forbidden", "not_found", "validation_failed", "conflict", "rate_limited"] as const;

export const fragment: OpenApiFragment = {
  tag: "Teams",
  paths: {
    "/api/v1/teams": {
      get: { summary: "List your teams", scope: "teams:members:read", response: z.array(teamResponse), errors: ["unauthorized", "forbidden", "rate_limited"] },
      post: { summary: "Create a team", scope: "teams:write", body: createTeamBody, response: teamResponse, status: 201, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}": {
      get: { summary: "Get a team", scope: "teams:members:read", params: idParams, response: teamResponse, errors: [...readErrors] },
      patch: { summary: "Change a team (admins)", scope: "teams:write", params: idParams, body: patchTeamBody, response: teamResponse, errors: [...writeErrors] },
      delete: { summary: "Delete a team (owners)", scope: "teams:write", params: idParams, response: z.null(), errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/memberships": {
      get: { summary: "List a team's members", scope: "teams:members:read", params: idParams, response: z.array(memberResponse), errors: [...readErrors] },
    },
    "/api/v1/teams/{id}/memberships/{userId}": {
      patch: { summary: "Change a member's role", scope: "teams:write", params: memberParams, body: memberPatchBody, response: memberResponse, errors: [...writeErrors] },
      delete: { summary: "Remove a member, or leave the team", scope: "teams:write", params: memberParams, query: removeQuery, response: removedResponse, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/invitations": {
      get: { summary: "List pending invitations (admins)", scope: "teams:members:read", params: idParams, response: z.array(invitationResponse), errors: [...readErrors] },
      post: { summary: "Invite someone by email (admins)", scope: "teams:write", params: idParams, body: createInvitationBody, response: invitationResponse, status: 201, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/invitations/{invitationId}": {
      delete: { summary: "Cancel an invitation (admins)", scope: "teams:write", params: invitationParams, response: z.null(), errors: [...writeErrors] },
    },
  },
};
