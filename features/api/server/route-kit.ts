import { BookingFailure } from "@/features/bookings/server/core";
import { DECISION_MESSAGES } from "@/features/bookings/server/decide";
import { type ApiCaller, authenticate, rateHeaders } from "@/lib/api/auth";
import type { ApiScope } from "@/lib/api/keys";
import { fail, ok } from "@/lib/api/respond";
import { getEnv } from "@/lib/env";
import { IntegrationError } from "@/lib/integrations/errors";
import { errorSummary, logger } from "@/lib/logger";
import { MeetingInputError } from "./meetings";

/** Shared glue of the `/api/v1` route handlers: authentication, envelope, error mapping. */

export function apiContext(caller?: ApiCaller) {
  const env = getEnv();
  return { appUrl: env.APP_URL, meetingServerName: env.meetingServer?.name ?? null, username: caller?.user.username ?? null, now: Date.now() };
}

export async function withCaller(request: Request, scope: ApiScope | null, handler: (caller: ApiCaller) => Promise<Response>): Promise<Response> {
  const caller = await authenticate(request, scope);
  if (caller instanceof Response) return caller;
  let response: Response;
  try {
    response = await handler(caller);
  } catch (error) {
    response = mapError(request, error);
  }
  for (const [name, value] of Object.entries(rateHeaders(caller.rate))) response.headers.set(name, value);
  return response;
}

export function mapError(request: Request, error: unknown): Response {
  if (error instanceof MeetingInputError) return fail(request, "validation_failed", error.message);
  if (error instanceof BookingFailure && error.code === "SLOT_UNAVAILABLE") return fail(request, "slot_unavailable", "That time is no longer available.");
  if (error instanceof BookingFailure) return fail(request, "conflict", DECISION_MESSAGES[error.code] ?? "This booking can't be changed that way.");
  if (error instanceof IntegrationError) {
    logger.warn("api.integration_failed", errorSummary(error));
    return fail(request, "integration_error", "The meeting server could not be reached. Try again.");
  }
  logger.error("api.failed", errorSummary(error));
  return fail(request, "internal", "Something went wrong.");
}

export { fail, ok };
