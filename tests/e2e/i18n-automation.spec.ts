import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, pickOption, queryValue, signUpVerified, waitForHydration } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";

test.describe.configure({ timeout: 150_000 });

const URL_ONE = "https://1.1.1.1/hooks/librecal";

test("a German host sees routing forms, webhooks and workflows in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Gerda Gastgeber", "i18nauto");
  const username = `aut${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  // Made in English: the data (names, titles, the address) stays as the host wrote it.
  await createEventType(page, "Erstgespräch", { minNotice: "0" });

  await page.goto("/routing-forms/new");
  await waitForHydration(page);
  await page.getByLabel("Name", { exact: true }).fill("Anfragen");
  await pickOption(page, page.locator("#newFieldType"), "Text");
  await page.getByRole("button", { name: "Add question" }).click();
  await page.locator("#f-label-0").fill("Firma");
  await page.locator("#f-key-0").fill("firma");
  await pickOption(page, page.locator("#fallback-kind"), "A custom message");
  await page.locator("#fallback-message").fill("Wir melden uns.");
  await page.getByRole("button", { name: "Create form" }).click();
  await expect(page).toHaveURL(/\/routing-forms\/(?!new$)[^/]+$/);
  const formId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.goto("/settings/webhooks?webhook=new");
  await page.locator("[data-shell=sheet]").getByLabel("Endpoint URL").fill(URL_ONE);
  await page.locator("[data-shell=sheet]").getByRole("button", { name: /^Save/ }).click();
  await expect(page.locator("[data-shell=sheet]").getByLabel("Signing secret")).toContainText("whsec_", { timeout: 15_000 });
  // A test ping puts one row in the delivery log, so the German log renders a row, not just its empty state.
  await page.goto("/settings/webhooks");
  await page.locator('[data-shell="main"]').getByRole("link", { name: /1\.1\.1\.1\/hooks\/librecal/ }).click();
  await page.locator("[data-shell=sheet-foot]").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Send test" }).click();
  const pings = 'select count(*)::text from webhook_delivery d join webhook w on w.id = d.webhook_id join "user" u on u.id = w.owner_user_id where u.email = $1 and d.trigger = $2';
  await expect.poll(() => queryValue<string>(pings, [email, "PING"]), { timeout: 15_000 }).toBe("1");

  await makeGerman(email);
  const fixtures = ["Anfragen", "Firma", "firma", "Wir melden uns.", "Erstgespräch", "erstgespraech", "Gerda Gastgeber", email, username, "localhost", "1.1.1.1/hooks/librecal", URL_ONE, "24-hour reminder", "whsec_"];
  const namespaces = ["routingForms", "automation", "shell", "ui", "common"] as const;
  const main = page.locator('[data-shell="main"]');
  const bar = page.locator('[data-shell="top-bar"]');

  // The list.
  await page.goto("/routing-forms");
  await expect(page).toHaveTitle(new RegExp(de("routingForms", "index.title")));
  await expect(bar.getByRole("heading", { name: de("routingForms", "index.title"), level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: de("routingForms", "index.new") })).toBeVisible();
  await expect(main.getByRole("link", { name: "Anfragen" })).toBeVisible();
  await expect(main.getByText("1 Frage")).toBeVisible();
  await expect(main.getByRole("switch", { name: "Anfragen nimmt Antworten an" })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The questions, rules, responses and share tabs.
  await page.goto(`/routing-forms/${formId}`);
  await waitForHydration(page);
  await expect(bar.getByRole("button", { name: de("routingForms", "form.save") })).toBeVisible();
  await expect(page.locator('[data-shell="view-row"]').getByRole("link", { name: new RegExp(`^${de("routingForms", "form.tabQuestions")}`) })).toBeVisible();
  await expect(main.getByText(de("routingForms", "fields.heading"), { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: de("routingForms", "fields.add") })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  await page.goto(`/routing-forms/${formId}?tab=rules`);
  await waitForHydration(page);
  await expect(main.getByText(de("routingForms", "rules.heading"), { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: de("routingForms", "rules.add") })).toBeVisible();
  await main.getByRole("button", { name: de("routingForms", "rules.add") }).click();
  await expect(main.getByRole("combobox", { name: de("routingForms", "rules.when") })).toContainText(de("routingForms", "rules.matchAll"));
  await expect(main.getByText(de("routingForms", "rules.rule").replace("{n}", "1"), { exact: true })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  await page.goto(`/routing-forms/${formId}?tab=responses`);
  await expect(main.getByText(de("routingForms", "responses.empty"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  await page.goto(`/routing-forms/${formId}?tab=share`);
  await expect(main.getByText(de("routingForms", "share.publicLink"), { exact: true })).toBeVisible();
  await expect(main.getByText(de("routingForms", "share.headlessHint"))).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The webhook list, its sheet and the deliveries tab.
  await page.goto("/settings/webhooks");
  await expect(page).toHaveTitle(new RegExp(de("automation", "webhooks.title")));
  await expect(bar.getByRole("heading", { name: de("automation", "webhooks.title"), level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: de("automation", "webhooks.newWebhook") })).toBeVisible();
  await expect(main.getByRole("link", { name: /1\.1\.1\.1\/hooks\/librecal/ })).toBeVisible();
  await expect(main.getByText("Erstellt, Abgesagt, Verschoben")).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  await main.getByRole("link", { name: /1\.1\.1\.1\/hooks\/librecal/ }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet.getByLabel(de("automation", "webhooks.sheet.endpointUrl"))).toHaveValue(URL_ONE);
  await expect(sheet.getByRole("checkbox", { name: de("automation", "webhooks.triggers.BOOKING_REQUESTED"), exact: true })).toBeVisible();
  await expect(sheet.getByText(de("automation", "webhooks.sheet.signingSecret"), { exact: true })).toBeVisible();
  await expect(sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: de("automation", "webhooks.sheet.save") })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: de("automation", "webhooks.sheet.moreActions") }).click();
  await expect(page.getByRole("menuitem", { name: de("automation", "webhooks.sheet.sendTest") })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: de("automation", "webhooks.sheet.rollItem") })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/settings/webhooks?tab=deliveries");
  await expect(page.locator('[data-shell="view-row"]').getByRole("link", { name: new RegExp(`^${de("automation", "webhooks.tabDeliveries")}`) })).toBeVisible();
  await expect(main.getByText(de("automation", "webhooks.log.testEvent"), { exact: true })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The workflow panel and its sheet (an event type brings the 24-hour reminder).
  const eventTypeId = await queryValue<string>('select e.id from event_type e join "user" u on u.id = e.owner_user_id where u.email = $1 and e.title = $2', [email, "Erstgespräch"]);
  await page.goto(`/event-types/${eventTypeId}?section=workflows`);
  await expect(main.getByRole("heading", { name: de("automation", "workflows.panel.title") })).toBeVisible();
  await expect(main.getByText(de("automation", "workflows.panel.introEventType"))).toBeVisible();
  await expect(main.getByText("E-Mail an die Teilnehmer: 24 Std. vor dem Beginn")).toBeVisible();
  await expect(main.getByRole("switch", { name: "24-hour reminder ist aktiv" })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);

  await main.getByRole("link", { name: de("automation", "workflows.panel.newWorkflow") }).click();
  await expect(sheet.getByRole("heading", { name: de("automation", "workflows.sheet.newTitle") })).toBeVisible();
  await expect(sheet.getByLabel(de("automation", "workflows.sheet.name"))).toHaveValue(de("automation", "workflows.sheet.newTitle"));
  await expect(sheet.getByLabel(de("automation", "workflows.sheet.subject"))).toHaveValue("Erinnerung: {event_name} am {date}");
  await expect(sheet.locator("[data-sheet-action]")).toContainText(de("automation", "workflows.sheet.save"));
  await expectNoEnglish(page, [...namespaces], [...fixtures, "{event_name}", "{host_name}", "{attendee_name}", "{attendee_email}", "{attendee_first_name}", "{attendee_last_name}", "{event_slug}", "{answer:<key>}", "{date}", "{time}", "{end_time}", "{timezone}", "{location}", "{booking_url}", "{cancel_url}", "{reschedule_url}", "{answers}"]);
});

test("?lang=en shows the automation pages in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18nautolang");
  await makeGerman(email);
  await page.goto("/routing-forms?lang=en");
  await expect(page.getByRole("heading", { name: "Routing forms", level: 1 })).toBeVisible();
  await page.goto("/settings/webhooks?lang=en");
  await expect(page.getByRole("heading", { name: "Webhooks", level: 1 })).toBeVisible();
});
