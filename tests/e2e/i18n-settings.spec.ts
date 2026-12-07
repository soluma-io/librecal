import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { configureProfile, pickOption, signUpVerified } from "./helpers";
import { de, expectNoEnglish } from "./i18n";

test.describe.configure({ timeout: 180_000 });

test("an English host picks Deutsch in Settings and finds settings, calendars, apps and the consent page in German", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Erika Mustermann", "i18nsettings");
  const username = `tse${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  const fixtures = [email, username, "Erika Mustermann", "localhost", "Europe Berlin", "Europe/Berlin", "Deutsch", "English", "CalDAV", "iCloud", ".ics"];
  const namespaces = ["settings", "shell", "ui", "common"] as const;
  const bar = page.locator('[data-shell="top-bar"]');

  // The release-notes path: Language -> Deutsch, saved on change, and the page follows at once.
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText("Settings");
  await pickOption(page, page.getByLabel("Language"), "Deutsch");
  // Not expectSaved: the save re-renders the page in German, which can clear the English "Saved."
  // before it is read. The German heading below is the proof that the language was saved.
  await expect(page.locator("main form[data-saving]")).toHaveCount(0);
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(de("settings", "profile.title"), { timeout: 30_000 });
  await expect(page).toHaveTitle(new RegExp(de("settings", "meta.settings")));
  await expect(page.getByText(de("settings", "profile.languageDescription"))).toBeVisible();
  await expect(page.getByText(de("settings", "profile.weekDescription"))).toBeVisible();
  await expect(page.getByText(/^GMT\+\d.* · jetzt \d/)).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The week-start names come from Intl, in German.
  await page.getByLabel(de("settings", "profile.weekLabel")).click();
  await expect(page.getByRole("option", { name: "Sonntag" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Montag" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The other tabs and the account's deletion.
  for (const tab of ["profile", "appearance", "booking"] as const) {
    await page.getByRole("navigation", { name: de("settings", "profile.title") }).getByRole("link", { name: de("settings", `profile.tabs.${tab}`), exact: true }).click();
    await expectNoEnglish(page, [...namespaces], fixtures);
  }
  await expect(page.getByText(de("settings", "profile.groupDescription"))).toBeVisible();
  await page.getByRole("navigation", { name: de("settings", "profile.title") }).getByRole("link", { name: de("settings", "profile.tabs.danger") }).click();
  await expect(page.getByText(de("settings", "profile.dangerDescription"))).toBeVisible();
  await page.getByRole("button", { name: de("settings", "account.trigger") }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading", { name: de("settings", "account.title") })).toBeVisible();
  await expect(dialog.getByText(de("settings", "account.body"))).toBeVisible();
  await expect(dialog.getByLabel(de("settings", "account.confirmLabel").replace("{email}", email))).toBeVisible();
  await dialog.getByLabel(de("settings", "account.confirmLabel").replace("{email}", email)).fill("falsch@example.org");
  await dialog.getByRole("button", { name: de("settings", "account.confirm") }).click();
  await expect(dialog.getByText(de("settings", "server.doesntMatch"))).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole("button", { name: de("settings", "account.cancel") }).click();

  // Calendars: the empty page, then the connect sheet in each of its three ways.
  await page.goto("/settings/calendars");
  await expect(page).toHaveTitle(new RegExp(de("settings", "meta.calendars")));
  await expect(page.getByText(de("settings", "calendars.empty"))).toBeVisible();
  await expect(bar.getByRole("link", { name: de("settings", "calendars.connectCalendar") })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await page.goto("/settings/calendars?sheet=connect&how=caldav");
  const sheet = page.getByRole("complementary", { name: de("settings", "connect.title") });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(de("settings", "connect.presets.icloud"))).toBeVisible();
  await expect(sheet.getByLabel(de("settings", "connect.serverUrl"))).toBeVisible();
  await expect(sheet.getByLabel(de("settings", "connect.password"))).toBeVisible();
  await expect(sheet.getByText(de("settings", "connect.passwordHint"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await page.goto("/settings/calendars?sheet=connect&how=feed");
  await expect(page.getByText(de("settings", "connect.feedHint"))).toBeVisible();
  await expect(page.getByLabel(de("settings", "connect.feedLabel"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await page.goto("/settings/calendars?sheet=connect&how=signin");
  await expect(page.getByText(de("settings", "connect.noProviders"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // A completed connect: the success banner on the calendars page is German too.
  const feedServer = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/calendar" });
    res.end("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//e2e//EN\r\nEND:VCALENDAR");
  });
  await new Promise<void>((resolve) => feedServer.listen(5298, resolve));
  try {
    await page.goto("/settings/calendars?sheet=connect&how=feed");
    await page.getByLabel(de("settings", "connect.feedLabel")).fill(`http://${process.env.E2E_HOST_FROM_APP ?? "localhost"}:5298/feed.ics`);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByText(de("settings", "server.feedAdded"))).toBeVisible({ timeout: 30_000 });
    await expectNoEnglish(page, [...namespaces], [...fixtures, "5298", "feed.ics"]);
  } finally {
    await new Promise<void>((resolve) => feedServer.close(() => resolve()));
  }

  // Connected apps, empty.
  await page.goto("/settings/apps");
  await expect(page).toHaveTitle(new RegExp(de("settings", "meta.connectedApps")));
  await expect(page.getByText(de("settings", "apps.empty"))).toBeVisible();
  await expect(page.getByText(de("settings", "apps.footnote"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The consent page an app sends someone to, and the answer.
  const response = await request.post("/api/v1/connect", { data: { name: "Planer", scopes: ["profile:read", "bookings:read"] } });
  expect(response.status()).toBe(201);
  const { data } = (await response.json()) as { data: { login: string } };
  await page.goto(new URL(data.login).pathname);
  await expect(page.getByRole("heading", { name: de("settings", "connect.page.title").replace("{app}", "Planer") })).toBeVisible();
  await expect(page.getByText(de("settings", "connect.page.willBeAble"))).toBeVisible();
  await expect(page.getByText(de("settings", "scopes.profileRead"))).toBeVisible();
  await expect(page.getByText(de("settings", "scopes.bookingsRead"))).toBeVisible();
  await expect(page.getByText(de("settings", "connect.page.warning").replace("{app}", "Planer"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], [...fixtures, "Planer"]);
  await page.getByRole("button", { name: de("settings", "connect.consent.deny") }).click();
  await expect(page.getByText(de("settings", "connect.consent.denied").replace("{app}", "Planer"))).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: de("settings", "connect.consent.close") })).toBeVisible();

  // The same link again: used already.
  await page.goto(new URL(data.login).pathname);
  await expect(page.getByText(de("settings", "connect.page.expired"))).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: de("settings", "meta.connectedApps") })).toBeVisible();
});
