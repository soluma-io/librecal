import { expect, test } from "@playwright/test";
import { execSql, guardBrowserErrors, queryValue, signUpVerified } from "./helpers";

guardBrowserErrors();

const TRIGGERS = ["Booking created", "Booking requested (needs confirmation)", "Booking cancelled", "Booking rescheduled", "Booking rejected", "No-show updated", "Meeting ended", "Routing form submitted"];
const URL_ONE = "https://1.1.1.1/hooks/librecal";

test("webhooks: a hook is made in the sheet, opens from its row, and its deliveries are a tab", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Wes Hook", "hooks");
  await page.goto("/settings/webhooks");
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.locator("h1")).toHaveText("Webhooks");
  await expect(page.locator("[data-shell=view-row]").getByRole("link", { name: /^Webhooks/ })).toHaveAttribute("aria-current", "page");

  // "+ New webhook" opens the sheet: its fields, its footer action.
  await bar.getByRole("link", { name: "New webhook" }).click();
  await expect(page).toHaveURL(/webhook=new/);
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet.getByLabel("Endpoint URL")).toBeVisible();
  await expect(sheet.getByText("Event types", { exact: true })).toBeVisible();
  for (const label of TRIGGERS) await expect(sheet.getByRole("checkbox", { name: label, exact: true })).toBeVisible();
  await expect(sheet.getByText("Signing secret", { exact: true })).toBeVisible();
  const foot = sheet.locator("[data-shell=sheet-foot]");
  await expect(foot.getByRole("button", { name: /^Save/ })).toBeVisible();
  // No action buttons in the sheet body.
  await expect(sheet.locator("div.overflow-y-auto [data-slot=button][data-variant=default]")).toHaveCount(0);

  // Save with the keyboard shortcut; the secret is shown once.
  await sheet.getByLabel("Endpoint URL").fill(URL_ONE);
  await sheet.getByRole("checkbox", { name: "Meeting ended" }).check();
  await sheet.getByLabel("Endpoint URL").press("ControlOrMeta+Enter");
  await sheet.getByLabel("Endpoint URL").press("ControlOrMeta+Enter").catch(() => {});
  await expect(sheet.getByLabel("Signing secret")).toContainText("whsec_", { timeout: 15_000 });
  // A second press while the first save is pending does not make a second webhook.
  // Counted for this user only: a retried run leaves the earlier attempt's hook in the database.
  const mine = `SELECT count(*)::text FROM webhook w JOIN "user" u ON u.id = w.owner_user_id WHERE w.url = $1 AND u.email = $2`;
  expect(await queryValue<string>(mine, [URL_ONE, email])).toBe("1");
  const main = page.locator("[data-shell=main]");
  const row = main.getByRole("link", { name: new RegExp("1.1.1.1/hooks/librecal") });
  await expect(row).toBeVisible();
  // The second press can land after the save, when the same shortcut is Done and closes the sheet.
  const done = sheet.getByRole("button", { name: /^Done/ });
  if (await done.isVisible()) await done.click({ timeout: 5_000 }).catch(() => {});
  await expect(page).not.toHaveURL(/webhook=/);
  await expect(sheet).toHaveCount(0);

  // The row opens the sheet by id; its footer menu has Send test, Roll secret, Delete.
  await row.click();
  await expect(page).toHaveURL(/webhook=[\w-]+/);
  await expect(page).not.toHaveURL(/webhook=new/);
  const hookId = new URL(page.url()).searchParams.get("webhook")!;
  await expect(sheet.getByLabel("Endpoint URL")).toHaveValue(URL_ONE);
  await expect(sheet.getByRole("checkbox", { name: "Meeting ended" })).toBeChecked();
  await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Send test" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Roll secret" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Save changes the triggers.
  await sheet.getByRole("checkbox", { name: "Rejected" }).check();
  await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: /^Save/ }).click();
  await expect(sheet.getByText("Triggers saved.")).toBeVisible();
  expect(await queryValue<string>(`SELECT array_to_string(triggers, ',') FROM webhook WHERE id = $1`, [hookId])).toContain("BOOKING_REJECTED");

  // The Active switch sits at the row's end.
  await page.goto("/settings/webhooks");
  const active = main.getByRole("switch", { name: `Send to ${URL_ONE}` });
  await expect(active).toBeChecked();

  // Deliveries: two rows, one failed; Show narrows to failed; a row's menu has Retry.
  
  const mk = (id: string, status: string, code: number, attempts: number, trigger: string) =>
    execSql(
      `INSERT INTO webhook_delivery (id, webhook_id, trigger, payload, status, attempts, response_status, latency_ms, error) VALUES ($1, $2, $3, '{}', $4, $5, $6, 180, $7)`,
      [id, hookId, trigger, status, attempts, code, status === "failed" ? "HTTP 500" : null],
    );
  await mk("d-e2e-ok", "success", 200, 1, "BOOKING_CREATED");
  await mk("d-e2e-bad", "failed", 500, 3, "BOOKING_REQUESTED");
  await page.getByRole("link", { name: /^Deliveries/ }).click();
  await expect(page).toHaveURL(/tab=deliveries/);
  await expect(page.locator("[data-shell=view-row]")).toContainText("50% delivered · 7 days");
  const table = main.getByRole("table", { name: "Deliveries" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("row", { name: /Booking requested/ })).toContainText("500");
  await page.locator("[data-shell=view-row]").getByRole("link", { name: "failed", exact: true }).click();
  await expect(page).toHaveURL(/show=failed/);
  await expect(table.getByRole("row")).toHaveCount(2);
  await table.getByRole("button", { name: /More actions for/ }).click();
  await page.getByRole("menuitem", { name: "Retry" }).click();
  // Retry clears the seeded error; the new attempt may fail again (the URL is unreachable) before
  // a poll sees "pending", so compare against the seeded state rather than the status alone.
  await expect
    .poll(() => queryValue<string>(`SELECT status || ':' || coalesce(error, '') FROM webhook_delivery WHERE id = 'd-e2e-bad'`, []), { timeout: 15_000 })
    .not.toBe("failed:HTTP 500");

  // Delete from the sheet's menu.
  await page.goto(`/settings/webhooks?webhook=${hookId}`);
  await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).not.toHaveURL(/webhook=/);
  await expect(main.getByText("No webhooks yet")).toBeVisible();
  expect(email).toContain("@");
});
