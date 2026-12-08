import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, firstSlotButton, guardBrowserErrors, pickFirstAvailableDay, pickOption, signUpVerified } from "./helpers";
import { de, expectNoEnglish } from "./i18n";
import { uniqueEmail, waitForEmailLink } from "./mailpit";

guardBrowserErrors();
test.describe.configure({ timeout: 150_000 });

test("a German visitor sees the manage page, the cancel form and the decide page in German", async ({ page, browser }) => {
  const hostEmail = await signUpVerified(page, "Gerda Gastgeber", "i18nmg");
  const username = `dmg${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  await createEventType(page, "Kennenlernen", { minNotice: "0" });
  await page.getByRole("link", { name: "Kennenlernen", exact: true }).click();
  await page.getByRole("navigation", { name: "Event type settings" }).getByRole("link", { name: "Privacy & security" }).click();
  await page.getByLabel("Requires confirmation").check();
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Event type saved.")).toBeVisible();

  // Booked with an English browser.
  const english = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "en-US" });
  const guest = await english.newPage();
  await guest.goto(`/${username}/kennenlernen`);
  await pickFirstAvailableDay(guest);
  await (await firstSlotButton(guest)).click();
  const guestEmail = uniqueEmail("buchender");
  await guest.getByLabel("Your name").fill("Erika Mustermann");
  await guest.getByLabel("Email").fill(guestEmail);
  await guest.getByRole("button", { name: "Request booking" }).click();
  await expect(guest.getByRole("heading", { name: "Waiting for the host to confirm" })).toBeVisible();
  const manageUrl = new URL(guest.url());
  manageUrl.searchParams.delete("new");
  const acceptUrl = await waitForEmailLink(hostEmail, /^New booking request: /, /https?:\/\/[^\s)\]]+\/decide\?action=accept[^\s)\]]+/);
  await english.close();

  const fixtures = [
    "Kennenlernen between Gerda Gastgeber and Erika Mustermann",
    "Kennenlernen",
    "Gerda Gastgeber",
    "Erika Mustermann",
    guestEmail,
    "Europe/Berlin",
  ];

  // The manage page of a pending booking, in German.
  const german = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "de-DE" });
  const visitor = await german.newPage();
  await visitor.goto(manageUrl.toString());
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(de("manage", "heading.pending"));
  await expect(visitor.getByText(de("manage", "badge.pending").replace("{host}", "Gerda Gastgeber"))).toBeVisible();
  await expect(visitor.getByText(de("manage", "facts.invitees"), { exact: true })).toBeVisible();
  await expectNoEnglish(visitor, ["manage", "common"], fixtures);

  // The cancel form.
  await visitor.getByRole("button", { name: de("manage", "actions.withdraw") }).click();
  await expect(visitor.getByLabel(de("manage", "cancelForm.reason"))).toBeVisible();
  await expect(visitor.getByRole("button", { name: de("manage", "cancelForm.confirm") })).toBeVisible();
  await expect(visitor.getByRole("button", { name: de("manage", "cancelForm.keep") })).toBeVisible();
  await expectNoEnglish(visitor, ["manage", "common"], fixtures);

  // ?lang=en wins over the browser.
  await visitor.goto(`${manageUrl.toString()}&lang=en`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Waiting for the host to confirm");

  // The decide page, then the confirmed booking.
  await visitor.goto(acceptUrl);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(de("decision", "page.acceptTitle"));
  await expect(visitor.getByText(de("decision", "page.invitee"), { exact: true })).toBeVisible();
  await expectNoEnglish(visitor, ["decision", "common"], [...fixtures, `${"Erika Mustermann"} (${guestEmail})`]);
  await visitor.getByRole("button", { name: de("decision", "accept") }).click();
  await expect(visitor.getByText(de("decision", "server.acceptedShort"))).toBeVisible();

  await visitor.goto(manageUrl.toString());
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(de("manage", "heading.confirmed"));
  await expect(visitor.getByRole("link", { name: de("manage", "calendar.apple") })).toBeVisible();
  await expect(visitor.getByRole("link", { name: de("manage", "actions.reschedule") })).toHaveAttribute("href", /lang=de|reschedule=/);
  await expectNoEnglish(visitor, ["manage", "common"], fixtures);
  await german.close();
});

test("the public routing form shows its chrome in German and follows ?lang=", async ({ page, browser }) => {
  await signUpVerified(page, "Rita Router", "i18nrf");
  await page.goto("/routing-forms/new");
  await page.getByLabel("Name", { exact: true }).fill("Qualify");
  await pickOption(page, page.locator("#newFieldType"), "Text");
  await page.getByRole("button", { name: "Add question" }).click();
  await page.locator("#f-label-0").fill("Firma");
  await page.locator("#f-key-0").fill("company");
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/routing-forms\/(?!new$)[^/]+$/);
  const formId = new URL(page.url()).pathname.split("/").at(-1)!;

  const german = await browser.newContext({ locale: "de-DE" });
  const visitor = await german.newPage();
  await visitor.goto(`/forms/${formId}`);
  await expect(visitor.getByRole("button", { name: de("manage", "form.continue") })).toBeVisible();
  await expectNoEnglish(visitor, ["manage", "common"], ["Qualify", "Firma"]);
  await visitor.goto(`/forms/${formId}?lang=en`);
  await expect(visitor.getByRole("button", { name: "Continue" })).toBeVisible();
  await german.close();
});
