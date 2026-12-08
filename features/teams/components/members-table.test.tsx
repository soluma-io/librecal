import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import enTeamMembers from "@/messages/en/team-members.json";
import { MembersTable, type MemberView } from "./members-table";

const member = (patch: Partial<MemberView>): MemberView => ({ userId: "u1", name: "Ada Lovelace", email: "ada@example.com", image: null, isManager: false, ...patch });

const render = (members: MemberView[]) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={{ teamMembers: enTeamMembers }}>
      <MembersTable members={members} selfId="nobody" showAttributes={false} menu={() => null} />
    </NextIntlClientProvider>,
  );

describe("the Members table", () => {
  it("shows a member's profile picture", () => {
    const html = render([member({ image: "https://pictures.example/ada.png" })]);
    expect(html).toContain('src="https://pictures.example/ada.png"');
    expect(html).not.toContain(">AL<");
  });

  it("shows initials only when there is no picture", () => {
    const html = render([member({ image: null })]);
    expect(html).not.toContain("<img");
    expect(html).toContain(">AL<");
  });
});
