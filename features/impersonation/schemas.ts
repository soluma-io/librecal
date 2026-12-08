import { z } from "zod";
import { IMPERSONATION_CONSENTS } from "@/lib/auth/impersonation-policy";

// English on the wire like every action; cataloged in `impersonation.server` and translated by useServerText.

/** Settings > Security: whether admins may sign in as this member (ADM-016). */
export const consentInput = z.enum(IMPERSONATION_CONSENTS, { message: "Choose whether admins may sign in as you." });

/** Administration > Users > a member > Sign in as: view only by default, and always a reason. */
export const startInput = z.object({
  userId: z.string().min(1).max(100),
  mode: z.enum(["read", "write"]).default("read"),
  reason: z.string().trim().min(1, "Say why you need to sign in as them.").max(500, "Keep the reason under 500 characters."),
});
