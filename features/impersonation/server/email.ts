import type { EmailRequest } from "@/lib/jobs/queues";

type Member = { name: string; email: string; timeZone: string; timeFormat: number };

/**
 * ADM-016: the email that tells a member an administrator signed in as them: who, when, how, why and
 * until when, in the member's time zone and clock, with a link to Settings > Security (their history
 * and their consent). The worker writes it in the member's language. No session tokens.
 */
export function impersonationStartedEmail(
  appUrl: string,
  started: { member: Member; admin: { name: string; email: string }; mode: "read" | "write"; reason: string; start: Date; end: Date },
): EmailRequest {
  const { member, admin } = started;
  return {
    to: member.email,
    template: "impersonation-started",
    props: {
      name: member.name || member.email,
      adminName: admin.name || admin.email,
      mode: started.mode,
      reason: started.reason,
      start: started.start.getTime(),
      end: started.end.getTime(),
      timeZone: member.timeZone,
      hour12: member.timeFormat === 12,
      url: `${appUrl.replace(/\/$/, "")}/settings/security`,
    },
  };
}
