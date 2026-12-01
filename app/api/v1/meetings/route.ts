import { getDb } from "@/db/client";
import { createApiMeeting, createMeetingInput, listApiMeetings } from "@/features/api/server/meetings";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { issues, readJson } from "@/lib/api/respond";
import { getEnv } from "@/lib/env";
import { createProviderFetch } from "@/lib/integrations/safe-fetch";

export const dynamic = "force-dynamic";

/** GET /api/v1/meetings (meetings:write): the rooms the caller made here that haven't ended. */
export async function GET(request: Request) {
  return withCaller(request, "meetings:write", async (caller) => ok(request, await listApiMeetings(getDb(), caller.user.id, Date.now())));
}

/**
 * POST /api/v1/meetings {title, start, end} (meetings:write), INT-018: a room on the own meeting
 * server for an instant meeting or an event in the caller's calendar. 501 without one.
 */
export async function POST(request: Request) {
  return withCaller(request, "meetings:write", async (caller) => {
    const server = getEnv().meetingServer;
    if (!server) return fail(request, "not_configured", "This instance has no meeting server.");
    const parsed = createMeetingInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const meeting = await createApiMeeting({ db: getDb(), server, fetch: createProviderFetch(), now: Date.now() }, caller.user.id, parsed.data);
    return ok(request, meeting, { status: 201 });
  });
}
