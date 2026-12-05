import { z } from "zod";
import { apiGuestsInput, apiLocationInput } from "@/features/api/server/booking-edits";
import type { OpenApiFragment } from "@/lib/api/openapi";
import { apiBookingResponse } from "./bookings";

/** `PATCH /api/v1/bookings/{uid}/location` and `POST /api/v1/bookings/{uid}/guests` (BKG-016). */

const uidParams = z.object({ uid: z.string() });
const errors = ["unauthorized", "forbidden", "validation_failed", "not_found", "conflict", "rate_limited"] as const;

export const fragment: OpenApiFragment = {
  tag: "Bookings",
  paths: {
    "/api/v1/bookings/{uid}/location": {
      patch: { summary: "Change a booking's location", scope: "bookings:create", params: uidParams, body: apiLocationInput, response: apiBookingResponse, errors: [...errors] },
    },
    "/api/v1/bookings/{uid}/guests": {
      post: { summary: "Add guests to a booking", scope: "bookings:create", params: uidParams, body: apiGuestsInput, response: apiBookingResponse, errors: [...errors] },
    },
  },
};
