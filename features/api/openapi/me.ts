import { z } from "zod";
import { API_SCOPES } from "@/lib/api/keys";
import type { OpenApiFragment } from "@/lib/api/openapi";

/** `/api/v1/me`: who the request acts for, and the app it came through. */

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
  key: z.object({ name: z.string(), scopes: z.array(scope) }).describe("The app the request came through: its name and scopes"),
});

export const fragment: OpenApiFragment = {
  tag: "Me",
  paths: {
    "/api/v1/me": {
      get: { summary: "Get the person the request acts for", scope: "profile:read", response: meResponse, errors: ["unauthorized", "forbidden", "rate_limited"] },
    },
  },
};
