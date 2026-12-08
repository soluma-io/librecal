import { describe, expect, it } from "vitest";
import { inviteUsersSchema, MAX_INVITE_EMAILS, splitInviteEmails } from "./schemas";

describe("splitInviteEmails", () => {
  it("takes one address per line or comma-separated, lower-cased and without repeats", () => {
    expect(splitInviteEmails("Ada@Example.com\nbob@example.com, carol@example.com;dan@example.com  ada@example.com\n\n")).toEqual({
      emails: ["ada@example.com", "bob@example.com", "carol@example.com", "dan@example.com"],
      invalid: [],
    });
  });

  it("keeps what was typed for an invalid address", () => {
    expect(splitInviteEmails("ok@example.com, not-an-address")).toEqual({ emails: ["ok@example.com"], invalid: ["not-an-address"] });
  });
});

describe("inviteUsersSchema", () => {
  const issue = (input: unknown) => {
    const result = inviteUsersSchema.safeParse(input);
    if (result.success) throw new Error("expected a failure");
    return result.error.issues[0];
  };

  it("defaults the role to member", () => {
    expect(inviteUsersSchema.parse({ emails: "a@example.com" })).toEqual({ emails: ["a@example.com"], role: "user" });
    expect(inviteUsersSchema.parse({ emails: "a@example.com", role: "admin" }).role).toBe("admin");
  });

  it("refuses no address, an invalid one, too many and an unknown role, on the addresses field", () => {
    expect(issue({ emails: " \n, " })).toMatchObject({ path: ["emails"], message: "Enter at least one email address" });
    expect(issue({ emails: "a@example.com\nnope" })).toMatchObject({ path: ["emails"], message: "Not a valid email address: nope" });
    const many = Array.from({ length: MAX_INVITE_EMAILS + 1 }, (_, i) => `p${i}@example.com`).join("\n");
    expect(issue({ emails: many })).toMatchObject({ path: ["emails"], message: `Invite at most ${MAX_INVITE_EMAILS} addresses at a time` });
    expect(issue({ emails: "a@example.com", role: "owner" }).path).toEqual(["role"]);
  });
});
