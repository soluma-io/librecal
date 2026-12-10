import { apiContext, ok, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** GET /api/v1/me (profile:read): who the key belongs to, their booking page and the key itself. */
export async function GET(request: Request) {
  return withCaller(request, "profile:read", async (caller) => {
    const ctx = await apiContext(caller);
    const u = caller.user;
    return ok(request, {
      name: u.name,
      email: u.email,
      username: u.username,
      timeZone: u.timeZone,
      locale: u.locale,
      weekStart: u.weekStart,
      timeFormat: u.timeFormat,
      bookingPageUrl: u.username ? `${ctx.appUrl}/${u.username}` : null,
      appUrl: ctx.appUrl,
      meetingServer: ctx.meetingServerName ? { name: ctx.meetingServerName } : null,
      key: { name: caller.keyName, scopes: caller.scopes },
    });
  });
}
