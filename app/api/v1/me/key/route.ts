import { getDb } from "@/db/client";
import { revokeApiKey } from "@/features/api/server/connect";
import { ok, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/me/key (any scope): the app disconnects itself; the key stops working at once. */
export async function DELETE(request: Request) {
  return withCaller(request, null, async (caller) => {
    await revokeApiKey(getDb(), { userId: caller.user.id, keyId: caller.keyId, now: Date.now() });
    return ok(request, { revoked: true });
  });
}
