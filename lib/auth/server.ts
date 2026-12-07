import { after } from "next/server";
import { getDb } from "@/db/client";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { type Auth, createAuth } from "./auth";
import type { OidcSignIn } from "./oidc-tokens";

// One Better Auth instance per process, created lazily so env is only read at runtime.
const globalForAuth = globalThis as unknown as { __meetpadAuth?: Auth };

/**
 * INT-017: connects the sign-in provider's calendars once the sign-in response is sent (Next's
 * `after`, drained on graceful shutdown), so a slow or failing CalDAV server never holds up or
 * breaks a sign-in. Imported lazily: the calendar layer isn't needed for any other auth request.
 */
function connectCalendarsAfterResponse(signIn: OidcSignIn): void {
  after(async () => {
    const [{ connectCalendarFromSignIn }, { getIntegrationDeps }] = await Promise.all([
      import("@/features/calendars/server/sign-in"),
      import("@/features/calendars/server/runtime"),
    ]);
    await connectCalendarFromSignIn(getIntegrationDeps(), signIn);
  });
}

export function getAuth(): Auth {
  if (!globalForAuth.__meetpadAuth) {
    const env = getEnv();
    const cipher = cipherFromEnv(env);
    globalForAuth.__meetpadAuth = createAuth({
      db: getDb(),
      env,
      // Links carry one-time tokens: they are sealed before they reach the job table.
      sendEmail: async (request) => {
        await enqueue("emailSend", sealEmail(cipher, request));
      },
      onOidcSignIn: connectCalendarsAfterResponse,
    });
  }
  return globalForAuth.__meetpadAuth;
}
