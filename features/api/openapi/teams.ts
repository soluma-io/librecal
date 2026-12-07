import { z } from "zod";
import { invitationBody, memberPatchBody, removeQuery } from "@/features/api/server/teams";
import { teamFormSchema } from "@/features/teams/schemas";
import type { OpenApiFragment } from "@/lib/api/openapi";

/** `/api/v1/teams`, its memberships and its invitations (API-009). The team's bookings are under Bookings. */

const limits = teamFormSchema.shape.bookingLimits.unwrap();

export const createTeamBody = teamFormSchema;
export const patchTeamBody = teamFormSchema.partial().strict().describe("Only the keys sent change. The team's managers may send bookingLimits and durationLimits alone; any other key needs an admin");
export const createInvitationBody = invitationBody;

export const teamResponse = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logoUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  isPrivate: z.boolean().describe("Only the people who run the team see who is in it"),
  bookingLimits: limits,
  durationLimits: limits,
  isManager: z.boolean().describe("Whether the person the request acts for manages the team"),
});

export const memberResponse = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  username: z.string().nullable(),
  isManager: z.boolean().describe("Whether the member manages the team"),
});

export const invitationResponse = z.object({
  id: z.string(),
  email: z.string(),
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

/** For the operations that need an admin: what an app gets instead. */
const ADMINS_ONLY = "Needs an admin. An app never acts with admin rights, so through an app this answers 403 (404 for a team the person is not in).";

export const fragment: OpenApiFragment = {
  tag: "Teams",
  paths: {
    "/api/v1/teams": {
      get: { summary: "List your teams", scope: "teams:members:read", note: "The teams the person manages.", response: z.array(teamResponse), errors: ["unauthorized", "forbidden", "rate_limited"] },
      post: { summary: "Create a team", scope: null, note: ADMINS_ONLY, body: createTeamBody, response: teamResponse, status: 201, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}": {
      get: { summary: "Get a team", scope: "teams:members:read", note: "For the team's managers.", params: idParams, response: teamResponse, errors: [...readErrors] },
      patch: { summary: "Change a team", scope: "schedules:write", note: "The team's managers change its limits; any other key needs an admin.", params: idParams, body: patchTeamBody, response: teamResponse, errors: [...writeErrors] },
      delete: { summary: "Delete a team", scope: null, note: ADMINS_ONLY, params: idParams, response: z.null(), errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/memberships": {
      get: { summary: "List a team's members", scope: "teams:members:read", note: "For the team's managers.", params: idParams, response: z.array(memberResponse), errors: [...readErrors] },
    },
    "/api/v1/teams/{id}/memberships/{userId}": {
      patch: { summary: "Make a member a manager, or not", scope: null, note: ADMINS_ONLY, params: memberParams, body: memberPatchBody, response: memberResponse, errors: [...writeErrors] },
      delete: { summary: "Remove a member", scope: null, note: ADMINS_ONLY, params: memberParams, query: removeQuery, response: removedResponse, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/invitations": {
      get: { summary: "List pending invitations", scope: "teams:members:read", note: ADMINS_ONLY, params: idParams, response: z.array(invitationResponse), errors: [...readErrors] },
      post: { summary: "Invite someone by email", scope: null, note: ADMINS_ONLY, params: idParams, body: createInvitationBody, response: invitationResponse, status: 201, errors: [...writeErrors] },
    },
    "/api/v1/teams/{id}/invitations/{invitationId}": {
      delete: { summary: "Cancel an invitation", scope: null, note: ADMINS_ONLY, params: invitationParams, response: z.null(), errors: [...writeErrors] },
    },
  },
};
