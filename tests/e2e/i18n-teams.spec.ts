import { expect, test } from "@playwright/test";
import { configureProfile, signUpVerified } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";
import { uniqueEmail } from "./mailpit";

test.describe.configure({ timeout: 150_000 });

test("a German host sees the teams, the team page and the team availability in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Erika Mustermann", "i18nteams");
  const username = `ter${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  await makeGerman(email);
  const stamp = Date.now().toString(36);
  const teamName = `Muster ${stamp}`;
  const teamSlug = `muster-${stamp}`;
  const invitee = uniqueEmail("einladung");
  const fixtures = [teamName, teamSlug, "Erika Mustermann", email, invitee, username, "localhost", "Europe Berlin", "Europe/Berlin", "/team/"];
  const namespaces = ["teams", "shell", "ui", "common", "settings"] as const;
  const bar = page.locator('[data-shell="top-bar"]');

  // The index, empty, and the new team sheet.
  await page.goto("/teams");
  await expect(page).toHaveTitle(new RegExp(de("teams", "index.title")));
  await expect(page.getByText(de("teams", "index.empty"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await bar.getByRole("link", { name: de("teams", "index.newTeam") }).click();
  const sheet = page.getByRole("complementary", { name: de("teams", "newTeam.title") });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(de("teams", "newTeam.intro"))).toBeVisible();
  await sheet.getByLabel(de("teams", "form.teamName")).fill(teamName);
  await expect(sheet.getByLabel(de("teams", "form.teamUrl"))).toHaveValue(teamSlug);
  await sheet.getByRole("button", { name: new RegExp(`^${de("teams", "newTeam.create")}`) }).click();
  await expect(page).toHaveURL(/\/teams\/[^/?]+$/, { timeout: 30_000 });
  const teamPath = new URL(page.url()).pathname;

  // The team's event types tab.
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(teamName);
  await expect(page.getByText(de("teams", "types.empty"))).toBeVisible();
  const row = page.locator('[data-shell="view-row"]');
  await expect(row).toContainText(de("teams", "tabs.yourRole").replace("{role}", de("teams", "roles.owner")));
  await expect(row.getByRole("link", { name: de("teams", "tabs.members"), exact: true })).toBeVisible();
  await expect(row.getByRole("link", { name: new RegExp(`^${de("teams", "tabs.settings")}`) })).toBeVisible();
  await bar.getByRole("button", { name: new RegExp(de("teams", "types.newEventType")) }).click();
  await expect(page.getByRole("menuitem", { name: de("teams", "kinds.round_robin") })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: de("teams", "kinds.collective") })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoEnglish(page, [...namespaces], fixtures);

  // Members and an invitation, in German end to end.
  await row.getByRole("link", { name: de("teams", "tabs.members"), exact: true }).click();
  await expect(page).toHaveURL(/tab=members/);
  await expect(page.getByRole("region", { name: de("teams", "members.aria") })).toBeVisible();
  await expect(page.getByText(de("teams", "members.you"))).toBeVisible();
  await bar.getByRole("link", { name: de("teams", "tabs.invite") }).click();
  const invite = page.getByRole("complementary", { name: de("teams", "invite.title") });
  await expect(invite).toBeVisible();
  await invite.getByLabel(de("teams", "invite.email"), { exact: true }).fill(invitee);
  await invite.getByRole("button", { name: new RegExp(`^${de("teams", "invite.send")}`) }).click();
  await expect(page.getByText(de("teams", "server.invitationSent").replace("{email}", invitee))).toBeVisible({ timeout: 30_000 });
  await page.goto(`${teamPath}?tab=members`);
  await expect(page.getByText(de("teams", "members.pendingInvitations"), { exact: false }).first()).toBeVisible();
  await expect(page.getByText(new RegExp(`${de("teams", "members.pendingUntil").split("{")[0]}`)).first()).toBeVisible();
  await page.getByRole("button", { name: `Weitere Aktionen für ${de("teams", "members.invitationFor").replace("{email}", invitee)}` }).click();
  await expect(page.getByRole("menuitem", { name: de("teams", "members.cancelInvitation") })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The member's own menu: leaving is offered, with its dialog.
  await page.getByRole("button", { name: "Weitere Aktionen für Erika Mustermann" }).click();
  await expect(page.getByRole("menuitem", { name: de("teams", "members.leaveTeam") })).toBeVisible();
  await page.getByRole("menuitem", { name: de("teams", "members.leaveTeam") }).click();
  const leave = page.getByRole("alertdialog");
  await expect(leave.getByRole("heading", { name: de("teams", "members.leaveTitle") })).toBeVisible();
  await expect(leave.getByText(de("teams", "members.removeBodySelf"))).toBeVisible();
  await expect(leave.getByText(de("teams", "members.reassign"))).toBeVisible();
  await leave.getByRole("button", { name: de("teams", "members.cancel") }).click();

  // The settings tab and its danger zone.
  await page.goto(`${teamPath}?tab=settings`);
  await expect(page.getByText(de("teams", "settings.nameDescription"))).toBeVisible();
  await expect(page.getByLabel(de("teams", "settings.teamName"), { exact: true })).toBeVisible();
  await expect(page.getByText(de("teams", "settings.dangerDescription"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await page.getByRole("button", { name: de("teams", "settings.delete") }).click();
  const remove = page.getByRole("alertdialog");
  await expect(remove.getByRole("heading", { name: de("teams", "settings.deleteTitle").replace("{name}", teamName) })).toBeVisible();
  await expect(remove.getByText(de("teams", "settings.deleteBody"))).toBeVisible();
  await remove.getByRole("button", { name: de("teams", "payload.cancel") }).click();

  // The team availability.
  await page.goto(`${teamPath}/availability`);
  await expect(page.getByRole("table", { name: de("teams", "availability.aria") })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /Erika Mustermann/ })).toBeVisible();
  await expect(page.getByText(de("teams", "availability.workingHours"), { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: de("teams", "availability.previous") })).toBeVisible();
  await expect(page.getByRole("link", { name: de("teams", "availability.week"), exact: true })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // A new team event type.
  await page.goto(`${teamPath}/event-types/new?type=round_robin`);
  await expect(page.getByText(de("teams", "scheduling.round_robin"), { exact: false }).first()).toBeVisible();
  await expect(bar).toContainText(de("teams", "meta.newEventType"));
  await page.getByLabel(de("eventTypes", "basics.title"), { exact: true }).fill("Erstgespräch");
  await bar.getByRole("button", { name: de("eventTypes", "editor.create") }).click();

  // Its hosts panel (a round robin type opens on its hosts), then the team's list of event types.
  const hosts = page.locator('[data-shell="main"]');
  await expect(hosts.getByRole("heading", { name: de("teams", "hosts.title"), exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(hosts.getByText(de("teams", "hosts.introRoundRobin"))).toBeVisible();
  await expect(hosts.getByText(de("teams", "hosts.none"))).toBeVisible();
  await expect(hosts.getByRole("switch", { name: de("teams", "hosts.assignAll") })).toBeVisible();
  await expect(hosts.getByRole("button", { name: de("teams", "hosts.save") })).toBeVisible();
  await hosts.getByLabel("Erika Mustermann").check();
  await expect(hosts.getByText(de("teams", "hosts.fixed"), { exact: true })).toBeVisible();
  await expect(hosts.getByLabel(de("teams", "hosts.priorityFor").replace("{name}", "Erika Mustermann"))).toBeVisible();
  await hosts.getByRole("button", { name: de("teams", "hosts.save") }).click();
  await expect(page.getByText(de("teams", "server.hostsSaved"))).toBeVisible({ timeout: 30_000 });
  await expectNoEnglish(page, [...namespaces, "eventTypes"], [...fixtures, "Erstgespräch", "erstgespraech"]);
  await page.goto(teamPath);
  const types = page.getByRole("region", { name: de("teams", "types.aria") });
  await expect(types.getByRole("link", { name: "Erstgespräch" })).toBeVisible();
  await expect(types.getByText(de("teams", "kinds.round_robin"), { exact: true })).toBeVisible();
  await expect(types.getByText("1 Gastgeber")).toBeVisible();
  await expect(types.getByRole("switch", { name: de("teams", "types.canBeBooked").replace("{title}", "Erstgespräch") })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], [...fixtures, "Erstgespräch", "/erstgespraech"]);
});

test("?lang=en shows the team pages in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18nteamlang");
  await makeGerman(email);
  await page.goto("/teams?lang=en");
  await expect(page.getByText("You’re not in a team yet.")).toBeVisible();
  await expect(page.locator('[data-shell="top-bar"]').getByRole("link", { name: "New team" })).toBeVisible();
});
