import { expect, type Page, test } from "@playwright/test";
import { addMemberAsAdmin, configureProfile, createTeamAsAdmin, expectAccessible, expectTopBar, firstSlotButton, guardBrowserErrors, pickFirstAvailableDay, pickOption, saveFromFooter, signUpAs, waitForHydration } from "./helpers";
import { uniqueEmail, waitForEmail } from "./mailpit";

/**
 * Teams end to end (critical flow 7): an admin makes a team and puts two people in it, a
 * round-robin event type with weighted and prioritised hosts sends each booking to the right host
 * (TEAM-005/006), and the team page's tabs work as one page (rules 13 and 14): Members, Invite,
 * Availability on request, Settings saved as they change.
 */

guardBrowserErrors();
test.describe.configure({ timeout: 150_000 });

async function book(page: Page, path: string, name: string) {
  await page.goto(path);
  await pickFirstAvailableDay(page);
  await (await firstSlotButton(page)).click();
  const email = uniqueEmail(name.toLowerCase().replace(/\W+/g, ""));
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("heading", { name: "You are scheduled" })).toBeVisible();
  return email;
}

test("round robin assigns each booking to the correct host (flow 7)", async ({ browser }) => {
  const stamp = Date.now().toString(36);
  const ruiContext = await browser.newContext();
  const rui = await ruiContext.newPage();
  const ruiEmail = await signUpAs(rui, "user", "Rui Robin", "rrmember");
  const olgaContext = await browser.newContext();
  const olga = await olgaContext.newPage();
  const olgaEmail = await signUpAs(olga, "user", "Olga Host", "rrhost");
  await configureProfile(olga, `olga${stamp}`, "UTC");

  // The admin makes the team and puts both in it; the admin is not in it.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signUpAs(admin, "admin", "Ari Admin", "rradmin");
  const teamId = await createTeamAsAdmin(admin, `Robin ${stamp}`);
  const teamPath = `/teams/${teamId}`;
  const teamSlug = `robin-${stamp}`;
  await expectAccessible(admin);
  await addMemberAsAdmin(admin, teamId, olgaEmail);
  await addMemberAsAdmin(admin, teamId, ruiEmail);

  // Round-robin event type with both hosts; Rui has the higher priority (TEAM-006).
  await admin.goto(`${teamPath}/event-types/new?type=round_robin`);
  await waitForHydration(admin);
  await admin.getByLabel("Title").fill("Team intro");
  const save = admin.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" });
  await save.click();
  // A new team event type opens on its hosts, which the editor's Save sends with the rest.
  await expect(admin).toHaveURL(/\/hosts$/);
  await expect(admin.locator("[data-shell=top-bar]")).toContainText("Team intro");
  await admin.getByLabel("Olga Host").check();
  await admin.getByLabel("Rui Robin").check();
  await pickOption(admin, admin.getByLabel("Priority for Rui Robin"), "highest");
  await expect(admin.locator("[data-shell=save-footer]")).toContainText("Unsaved changes");
  await save.click();
  await expect(admin.getByText("Hosts saved.")).toBeVisible();
  await expect(admin.locator("[data-shell=save-footer]")).not.toContainText("Unsaved changes");
  await expectAccessible(admin);
  await admin.getByRole("navigation", { name: "Event type settings" }).getByRole("link", { name: "Limits & buffers" }).click();
  await admin.getByLabel("Minimum notice", { exact: true }).fill("0");
  await save.click();
  await expect(admin.getByText("Event type saved.")).toBeVisible();

  // The public team page lists it (TEAM-001).
  const guestContext = await browser.newContext({ timezoneId: "UTC" });
  const guest = await guestContext.newPage();
  await guest.goto(`/team/${teamSlug}`);
  await expect(guest.getByRole("heading", { name: `Robin ${stamp}` })).toBeVisible();
  await expect(guest.getByRole("link", { name: /Team intro/ })).toBeVisible();
  await expectAccessible(guest);

  // 1st booking: tie on load, so priority decides: Rui.
  const firstEmail = await book(guest, `/team/${teamSlug}/team-intro`, "First Guest");
  await expect(guest.getByText("Rui Robin", { exact: true })).toBeVisible();
  await expectAccessible(guest);

  // Rescheduling from the confirmation page opens the team's booking page, not the host's (BKG-009).
  const reschedule = guest.getByRole("link", { name: "Reschedule" });
  await expect(reschedule).toHaveAttribute("href", new RegExp(`^/team/${teamSlug}/team-intro\\?reschedule=`));
  await reschedule.click();
  await expect(guest.getByText(/Rescheduling your booking from/)).toBeVisible();
  await waitForEmail(firstEmail, /^Confirmed: Team intro/);
  await waitForEmail(ruiEmail, /^Confirmed: Team intro/);

  // 2nd booking of the same earliest slot: Rui is busy then, so Olga gets it.
  await book(guest, `/team/${teamSlug}/team-intro`, "Second Guest");
  await expect(guest.getByText("Olga Host", { exact: true })).toBeVisible();

  // After cancelling, "Book again" also points at the team's booking page.
  await guest.getByRole("button", { name: "Cancel booking" }).click();
  await guest.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(guest.getByRole("heading", { name: "This booking is cancelled" })).toBeVisible();
  await expect(guest.getByRole("link", { name: "Book again" })).toHaveAttribute("href", `/team/${teamSlug}/team-intro`);

  // The host's Bookings: the team's badge, and the team filter separates team from personal bookings.
  await rui.goto("/bookings");
  await expect(rui.getByText("First Guest").first()).toBeVisible();
  await expect(rui.getByText(`Team: Robin ${stamp}`).first()).toBeAttached();
  await rui.locator("[data-shell=view-row]").getByRole("button", { name: /^Filter/ }).click();
  await pickOption(rui, rui.getByLabel("Team", { exact: true }), "Personal only");
  await expect(rui).toHaveURL(/team=personal/);
  await expect(rui.getByText("First Guest")).toHaveCount(0);
  await rui.locator("[data-shell=view-row]").getByRole("button", { name: /^Filter/ }).click();
  await pickOption(rui, rui.getByLabel("Team", { exact: true }), `Robin ${stamp}`);
  await expect(rui.getByText("First Guest").first()).toBeVisible();
  await expectAccessible(rui);

  // A new collective event type starts without hosts: both pages warn until hosts are set; "assign
  // all team members" fixes it for everyone, including people who join later.
  await admin.goto(`${teamPath}/event-types/new?type=collective`);
  await waitForHydration(admin);
  await admin.getByLabel("Title").fill("All hands");
  await admin.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText(/No hosts yet, so the booking page shows no times/)).toBeVisible();
  await admin.goto(teamPath);
  await expect(admin.getByText("No hosts · no times offered")).toBeVisible();
  await admin.getByRole("link", { name: "All hands" }).click();
  await admin.getByRole("switch", { name: "Assign all team members" }).click();
  await expect(admin.getByLabel("Rui Robin")).toBeChecked();
  await expect(admin.getByLabel("Rui Robin")).toBeDisabled();
  await admin.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Hosts saved.")).toBeVisible();
  await expect(admin.getByText(/No hosts yet/)).toHaveCount(0);
  await expectAccessible(admin);
  await admin.goto(teamPath);
  await expect(admin.getByText("No hosts · no times offered")).toHaveCount(0);
  await expect(admin.getByText("All team members")).toBeVisible();

  await Promise.all([guestContext.close(), adminContext.close(), olgaContext.close(), ruiContext.close()]);
});

test("team page: tabs, Availability from another tab, invitations, Settings saved as they change", async ({ browser }) => {
  const stamp = Date.now().toString(36);
  const admin = await (await browser.newContext()).newPage();
  const invited = await (await browser.newContext()).newPage();
  await signUpAs(admin, "admin", "Tess Tabs", "tabsadmin");
  const invitedEmail = await signUpAs(invited, "user", "Abel Accept", "tabsaccept");
  await admin.setViewportSize({ width: 1440, height: 900 });

  const teamId = await createTeamAsAdmin(admin, `Tabs ${stamp}`);
  const teamPath = `/teams/${teamId}`;
  const bar = admin.locator("[data-shell=top-bar]");
  await expectTopBar(admin, "Teams", [`Tabs ${stamp}`]);
  await expect(admin.getByText("No event types yet")).toBeVisible();
  // Eight tabs; the ones that do not fit fold into "+N More" (rule 13).
  const tabs = admin.getByRole("navigation", { name: `Tabs ${stamp}` });
  await expect(tabs.getByRole("link", { name: /^Event types/ })).toHaveAttribute("aria-current", "page");

  // The admin adds themselves from the quiet line, and is then a team member like anyone else.
  await expect(admin.getByText("You are not in this team.")).toBeVisible();
  await admin.getByRole("button", { name: "Add me" }).click();
  await expect(admin.getByText("You are not in this team.")).toHaveCount(0);

  // Availability is loaded on request: opening it from another tab shows the members' grid.
  await admin.goto(`${teamPath}?tab=members`);
  await tabs.getByRole("link", { name: /^Availability/ }).click();
  await expect(admin).toHaveURL(/tab=availability/);
  await expect(admin.getByRole("rowheader", { name: /Tess Tabs/ })).toBeVisible();
  await expectAccessible(admin);

  // Invite by email from the Members tab's sheet; the person answers on their Home.
  await admin.goto(`${teamPath}?tab=members`);
  await expect(bar.locator("[data-primary-action]")).toHaveText("Member");
  await bar.getByRole("button", { name: "More actions", exact: true }).click();
  await admin.getByRole("menuitem", { name: "Invite" }).click();
  const sheet = admin.locator("[data-shell=sheet]");
  await waitForHydration(admin);
  await sheet.getByLabel("Email address").fill(invitedEmail);
  await sheet.getByRole("button", { name: /^Send invite/ }).click();
  await expect(sheet.getByText(`Invitation sent to ${invitedEmail}.`)).toBeVisible();
  await waitForEmail(invitedEmail, /invited you to Tabs/);
  await admin.goto(`${teamPath}?tab=members`);
  await expect(admin.getByRole("table", { name: "Pending invitations" })).toContainText(invitedEmail);
  await invited.goto("/home");
  await invited.getByRole("button", { name: `Accept the invitation to Tabs ${stamp}` }).click();
  await expect(invited.getByText(`You joined Tabs ${stamp}.`)).toBeVisible();
  // A team member who does not manage the team does not get its page.
  expect((await invited.goto(teamPath))?.status()).toBe(404);

  // The admin makes them a manager from the row's ⋮, then removes them, which asks first.
  await admin.goto(`${teamPath}?tab=members`);
  const row = admin.getByRole("table", { name: "Team members" }).getByRole("row").filter({ hasText: invitedEmail });
  await row.getByRole("button", { name: "More actions for Abel Accept" }).click();
  await admin.getByRole("menuitem", { name: "Make manager" }).click();
  await expect(row).toContainText("Manager");
  await expect((await invited.goto(teamPath))?.status()).toBe(200);
  await row.getByRole("button", { name: "More actions for Abel Accept" }).click();
  await admin.getByRole("menuitem", { name: "Remove" }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);

  // Settings (rule 13): one column, saved from the footer like every item's page; Cancel goes back to Teams.
  await admin.goto(`${teamPath}?tab=settings`);
  await waitForHydration(admin);
  const footer = admin.locator("[data-shell=save-footer]");
  await expect(footer.getByRole("button", { name: /^Save/ })).toBeDisabled();
  await expect(footer.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/teams");
  await expect(admin.getByRole("link", { name: "Webhooks for this team" })).toHaveAttribute(
    "href",
    `/settings/integrations?tab=webhooks&scope=team:${teamId}`,
  );
  await expectAccessible(admin);
  // A refused value stays in its field with the reason under it; nothing is saved until it is fixed.
  const color = admin.getByLabel("Brand color", { exact: true });
  await color.fill("blue");
  await admin.getByLabel("Team name").fill(`Tabs ${stamp} renamed`);
  await footer.getByRole("button", { name: /^Save/ }).click();
  await expect(admin.getByText("Use a hex color like #2563eb")).toBeVisible();
  await expect(color).toHaveAttribute("aria-invalid", "true");
  await expect(footer).toContainText("Not saved: fix the highlighted fields.");
  await color.fill("#2563eb");
  await saveFromFooter(admin);
  await admin.reload();
  await expectTopBar(admin, "Teams", [`Tabs ${stamp} renamed`]);
  await expect(admin.getByLabel("Brand color", { exact: true })).toHaveValue("#2563eb");
  // Delete team is the Danger zone, behind a confirm.
  await expect(admin.getByRole("heading", { name: "Danger zone" })).toBeVisible();
  await admin.getByRole("button", { name: "Delete team" }).click();
  await expect(admin.getByRole("alertdialog")).toBeVisible();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(admin.getByRole("alertdialog")).toHaveCount(0);
  await expect(admin).toHaveURL(/\?tab=settings$/);
});
