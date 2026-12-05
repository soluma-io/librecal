import type { Env } from "@/lib/env";
import type { EmailRequest } from "@/lib/jobs/queues";
import type { TeamRole } from "./access";

/** The team invitation email, built the same way for the dashboard action and the REST API (TEAM-002). */
export function invitationEmail(env: Env, invite: { teamName: string; inviterName: string }, to: string, role: TeamRole): EmailRequest {
  return {
    to,
    template: "team-invitation",
    props: {
      teamName: invite.teamName,
      inviterName: invite.inviterName,
      role,
      url: `${env.APP_URL}/teams`,
      // OIDC_ONLY: invited people join through the identity provider, not an email link.
      ...(env.OIDC_ONLY && env.oidc && { signInWith: env.oidc.name }),
    },
  };
}
