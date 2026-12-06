import { z } from "zod";
import { API_SCOPES } from "@/lib/api/keys";
import type { OpenApiFragment } from "@/lib/api/openapi";

/** `/api/v1/me/**` and `/api/v1/connect/**`. Their route files keep the body checks private, so the copies live here. */

const scope = z.enum(API_SCOPES);

export const meResponse = z.object({
  name: z.string(),
  email: z.string(),
  username: z.string().nullable(),
  timeZone: z.string(),
  locale: z.string(),
  weekStart: z.number().int(),
  timeFormat: z.number().int(),
  bookingPageUrl: z.string().nullable(),
  appUrl: z.string(),
  meetingServer: z.object({ name: z.string() }).nullable(),
  key: z.object({ name: z.string(), scopes: z.array(scope) }),
});

/** Copy of what `POST /api/v1/connect` reads from its body; unknown scopes are dropped, an empty list means the pre-0.9 defaults. */
export const connectBody = z.object({
  name: z.string().optional().describe("The app's name, shown on the consent page (at most 60 characters are kept)"),
  scopes: z.array(z.string()).optional().describe("Wanted scopes; none means the seven scopes that existed before 0.9"),
});

export const connectResponse = z.object({
  login: z.string().describe("The link the person opens while signed in"),
  poll: z.object({ endpoint: z.string(), token: z.string() }),
  expiresAt: z.iso.datetime(),
  scopes: z.array(scope),
});

/** Copy of `POST /api/v1/connect/poll`'s body (it also accepts a form `token=`). */
export const pollBody = z.object({ token: z.string() });

export const pollResponse = z.object({
  status: z.literal("approved"),
  apiKey: z.string(),
  keyPrefix: z.string(),
  username: z.string(),
  name: z.string(),
  scopes: z.array(scope),
});

export const fragment: OpenApiFragment = {
  tag: "Me",
  paths: {
    "/api/v1/me": {
      get: { summary: "Get the caller", scope: "profile:read", response: meResponse, errors: ["unauthorized", "forbidden", "rate_limited"] },
    },
    "/api/v1/me/key": {
      delete: { summary: "Revoke the calling key", scope: null, response: z.object({ revoked: z.literal(true) }), errors: ["unauthorized", "rate_limited"] },
    },
    "/api/v1/connect": {
      post: { summary: "Start connecting an app", scope: null, public: true, body: connectBody, response: connectResponse, status: 201, errors: ["validation_failed", "rate_limited"] },
    },
    "/api/v1/connect/poll": {
      post: { summary: "Poll a connection request", scope: null, public: true, body: pollBody, response: pollResponse, errors: ["validation_failed", "rate_limited"] },
    },
  },
};
