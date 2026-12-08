import { z } from "zod";

/** At most this many addresses in one invitation. */
export const MAX_INVITE_EMAILS = 20;

const address = z.string().email().max(254);

/**
 * The Invite sheet's addresses: one per line or separated by commas (semicolons and spaces work
 * too), lower-cased and without repeats. `invalid` keeps what was typed, for the error.
 */
export function splitInviteEmails(raw: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const token = part.trim();
    if (!token) continue;
    if (!address.safeParse(token).success) {
      invalid.push(token);
      continue;
    }
    const email = token.toLowerCase();
    if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/** Settings > Users > Invite: the addresses as typed, and the role every one of them gets. */
export const inviteUsersSchema = z
  .object({
    emails: z.string().max(10_000),
    role: z.enum(["user", "admin"]).default("user"),
  })
  .transform((input, ctx) => {
    const { emails, invalid } = splitInviteEmails(input.emails);
    if (invalid.length > 0) {
      ctx.addIssue({ code: "custom", path: ["emails"], message: `Not a valid email address: ${invalid.slice(0, 5).join(", ")}` });
      return z.NEVER;
    }
    if (emails.length === 0) {
      ctx.addIssue({ code: "custom", path: ["emails"], message: "Enter at least one email address" });
      return z.NEVER;
    }
    if (emails.length > MAX_INVITE_EMAILS) {
      ctx.addIssue({ code: "custom", path: ["emails"], message: `Invite at most ${MAX_INVITE_EMAILS} addresses at a time` });
      return z.NEVER;
    }
    return { emails, role: input.role };
  });

export type InviteUsersInput = z.output<typeof inviteUsersSchema>;
