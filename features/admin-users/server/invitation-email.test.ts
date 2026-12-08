import { describe, expect, it } from "vitest";
import { renderEmail } from "@/lib/email/templates";
import { emailContent } from "@/lib/jobs/queues";
import { instanceInvitationEmail } from "./invitations";

const env = { APP_URL: "https://cal.example.com/", OIDC_ONLY: false, oidc: null };
const oidc = { name: "Acme ID" } as unknown as NonNullable<Parameters<typeof instanceInvitationEmail>[0]["oidc"]>;

describe("instance invitation email", () => {
  it("links to the sign-in page and passes the queue's schema", () => {
    const request = instanceInvitationEmail(env, { inviterName: "Ada", role: "admin" }, "new@example.com");
    expect(request).toEqual({ to: "new@example.com", template: "instance-invitation", props: { inviterName: "Ada", role: "admin", url: "https://cal.example.com/login" } });
    expect(emailContent.safeParse(request).success).toBe(true);
  });

  it("tells the invitee how to create the account: an email link, or the identity provider with OIDC_ONLY", async () => {
    const byLink = await renderEmail(instanceInvitationEmail(env, { inviterName: "Ada", role: "user" }, "new@example.com"));
    expect(byLink.subject).toContain("Ada invited you to");
    expect(byLink.text).toContain("as a member");
    expect(byLink.text).toContain("Email me a sign-in link");
    expect(byLink.text).toContain("14 days");
    const admin = await renderEmail(instanceInvitationEmail(env, { inviterName: "Ada", role: "admin" }, "new@example.com"));
    expect(admin.text).toContain("as an admin");
    const bySso = await renderEmail(instanceInvitationEmail({ ...env, OIDC_ONLY: true, oidc }, { inviterName: "Ada", role: "user" }, "new@example.com"));
    expect(bySso.text).toContain("Sign in with Acme ID, using this email address");
    expect(bySso.text).not.toContain("Email me a sign-in link");
  });

  it("is written in German for a German recipient", async () => {
    const email = await renderEmail(instanceInvitationEmail(env, { inviterName: "Ada", role: "admin" }, "neu@example.com"), undefined, { locale: "de" });
    expect(email.subject).toContain("hat Sie zu");
    expect(email.text).toContain("als Administrator");
  });
});
