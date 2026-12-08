import { describe, expect, it } from "vitest";
import { emailContent } from "@/lib/jobs/queues";
import { impersonationStartedEmail } from "./email";

describe("impersonationStartedEmail (ADM-016)", () => {
  const started = {
    member: { name: "Mo", email: "mo@example.com", timeZone: "Europe/Berlin", timeFormat: 12 },
    admin: { name: "Ada", email: "ada@example.com" },
    mode: "read" as const,
    reason: "Help with a booking",
    start: new Date("2030-01-07T10:00:00Z"),
    end: new Date("2030-01-07T11:00:00Z"),
  };

  it("goes to the member, in their time zone and clock, with a link to Settings > Security", () => {
    const { to, ...content } = impersonationStartedEmail("https://cal.example.com/", started);
    expect(to).toBe("mo@example.com");
    expect(emailContent.parse(content)).toEqual({
      template: "impersonation-started",
      props: {
        name: "Mo",
        adminName: "Ada",
        mode: "read",
        reason: "Help with a booking",
        start: Date.parse("2030-01-07T10:00:00Z"),
        end: Date.parse("2030-01-07T11:00:00Z"),
        timeZone: "Europe/Berlin",
        hour12: true,
        url: "https://cal.example.com/settings/security",
      },
    });
  });

  it("names people by address when they have no name, and uses a 24-hour clock otherwise", () => {
    const email = impersonationStartedEmail("https://cal.example.com", {
      ...started,
      member: { ...started.member, name: "", timeFormat: 24 },
      admin: { name: "", email: "ada@example.com" },
    });
    expect(email).toMatchObject({ props: { name: "mo@example.com", adminName: "ada@example.com", hour12: false } });
  });
});
