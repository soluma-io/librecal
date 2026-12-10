import type { Env } from "@/lib/env";
import type { EmailRequest } from "@/lib/jobs/queues";

/**
 * The team invitation email, built the same way for the dashboard action and the REST API (TEAM-002).
 * An invitation always joins as a team member; a fourth argument (the old role) is ignored.
 */
export function invitationEmail(env: Env, invite: { teamName: string; inviterName: string }, to: string, _role?: string): EmailRequest {
  return {
    to,
    template: "team-invitation",
    props: {
      teamName: invite.teamName,
      inviterName: invite.inviterName,
      role: "member",
      // Home, where a pending invitation shows with Accept and Decline.
      url: `${env.APP_URL}/home`,
      // OIDC-only (the organization's choice, else OIDC_ONLY; callers pass organizationEnv):
      // invited people join through the identity provider, not an email link.
      ...(env.OIDC_ONLY && env.oidc && { signInWith: env.oidc.name }),
    },
  };
}
