import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, withCaller } from "@/features/api/server/route-kit";
import { deleteApiInvitation } from "@/features/api/server/teams";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/teams/{id}/invitations/{invitationId}: cancels a pending invitation. Admins only, so 403 through an app. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/invitations/[invitationId]">) {
  const { id, invitationId } = await ctx.params;
  return withCaller(request, null, async (caller) =>
    respond(request, await deleteApiInvitation(getDb(), actorOf(caller), id, invitationId)),
  );
}
