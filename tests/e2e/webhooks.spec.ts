import { expect, test } from "@playwright/test";
import { createTeamAsAdmin, execSql, expectTopBar, guardBrowserErrors, pickOption, queryValue, sectionAdd, signUpAs, waitForHydration } from "./helpers";

guardBrowserErrors();

const URL_ONE = "https://1.1.1.1/hooks/meetpad";

test("webhooks: an admin makes one for a team on its own page, finds it by scope, reads and retries its deliveries", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpAs(page, "admin", "Wes Hook", "hooks");
  const stamp = Date.now().toString(36);
  const teamName = `Hooks ${stamp}`;
  const teamId = await createTeamAsAdmin(page, teamName);

  // Settings > Integrations, Webhooks tab.
  await page.goto("/settings/integrations?tab=webhooks");
  const bar = page.locator("[data-shell=top-bar]");
  const main = page.locator("[data-shell=main]");
  // Save (and Done after creating) sit in the page's footer, never in the top bar.
  const foot = page.locator("[data-shell=save-footer]");
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText("Integrations");
  await sectionAdd(page, "Webhooks", "Create webhook").click();

  // A new webhook is a page: Save waits for an address, a scope and one filter.
  await expect(page).toHaveURL(/\/settings\/integrations\/webhooks\/new$/);
  await waitForHydration(page);
  await expectTopBar(page, "Integrations", ["New webhook"]);
  const save = foot.getByRole("button", { name: /^Save/ });
  await expect(bar.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await page.getByLabel("Endpoint URL").fill(URL_ONE);
  await expect(save).toBeDisabled();
  await pickOption(page, page.getByLabel("Covers"), "A team's bookings");
  await page.locator("#scope-target").click();
  await page.getByRole("option", { name: teamName }).click();
  // A new webhook starts with bookings created, cancelled and moved; add every Meetings event.
  await expect(page.getByLabel("Event of filter 1")).toHaveText("Created");
  await pickOption(page, page.getByLabel("Subject of filter 4"), "Meetings");
  await expect(page.getByLabel("Event of filter 4")).toHaveText("All");
  await expect(save).toBeEnabled();
  await save.click();

  // The secret is shown once; Done opens the webhook's page.
  await expect(page.getByLabel("Signing secret")).toHaveValue(/^whsec_/, { timeout: 15_000 });
  await foot.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/webhooks\/(?!new$)[\w-]+$/);
  const hookId = page.url().split("/").pop()!;
  expect(await queryValue<string>(`SELECT team_id FROM webhook WHERE id = $1`, [hookId])).toBe(teamId);
  expect(await queryValue<string>(`SELECT array_to_string(triggers, ',') FROM webhook WHERE id = $1`, [hookId])).toContain("MEETING_STARTED");

  // An organization-wide webhook, so the Organization scope has a chip whatever ran before this
  // spec (a CI shard starts from an empty database). Inactive: it never delivers.
  const orgHookId = `org-${stamp}`;
  await execSql(
    `INSERT INTO webhook (id, organization_id, owner_user_id, instance_wide, url, encrypted_secret, triggers, active)
     SELECT $1, organization_id, owner_user_id, true, 'https://1.1.1.1/hooks/org', encrypted_secret, triggers, false FROM webhook WHERE id = $2`,
    [orgHookId, hookId],
  );

  // The team's Settings link opens the list filtered to that team's webhooks.
  await page.goto(`/teams/${teamId}?tab=settings`);
  await page.getByRole("link", { name: "Webhooks for this team" }).click();
  await expect(page).toHaveURL(new RegExp(`scope=team(:|%3A)${teamId}`));
  const table = main.getByRole("table", { name: "Webhooks" });
  // Other runs leave webhooks to the same address, so the row is found by its id.
  const row = table.getByTestId(`webhook-row-${hookId}`);
  await expect(row).toBeVisible();
  await expect(table).toContainText(`Team ${teamName}`);
  await main.getByRole("navigation", { name: "Scopes" }).getByRole("link", { name: /^Organization/ }).click();
  await expect(page).toHaveURL(/scope=organization/);
  await expect(row).toHaveCount(0);
  await main.getByRole("navigation", { name: "Scopes" }).getByRole("link", { name: /^Teams/ }).click();
  await row.getByRole("link", { name: "Open 1.1.1.1/hooks/meetpad" }).click();
  await expect(page).toHaveURL(new RegExp(`/settings/integrations/webhooks/${hookId}$`));

  // Changing a field enables Save; Save says so.
  await waitForHydration(page);
  await expect(foot.getByRole("button", { name: /^Save/ })).toBeDisabled();
  await page.getByRole("switch", { name: "Send events to this address" }).click();
  await foot.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(await queryValue<boolean>(`SELECT active FROM webhook WHERE id = $1`, [hookId])).toBe(false);

  // Deliveries: two rows, one failed; Failed narrows the log; a failed row's menu has Retry.
  const mk = (id: string, status: string, code: number, attempts: number, trigger: string) =>
    execSql(
      `INSERT INTO webhook_delivery (id, webhook_id, trigger, payload, status, attempts, response_status, latency_ms, error) VALUES ($1, $2, $3, '{}', $4, $5, $6, 180, $7)`,
      [`${id}-${stamp}`, hookId, trigger, status, attempts, code, status === "failed" ? "HTTP 500" : null],
    );
  await mk("d-ok", "success", 200, 1, "BOOKING_CREATED");
  await mk("d-bad", "failed", 500, 3, "BOOKING_REQUESTED");
  await page.reload();
  const log = main.getByRole("table", { name: "Deliveries" });
  await expect(log.getByRole("row")).toHaveCount(3);
  await page.getByRole("navigation", { name: "Deliveries shown" }).getByRole("link", { name: /^Failed/ }).click();
  await expect(page).toHaveURL(/show=failed/);
  await expect(log.getByRole("row")).toHaveCount(2);
  await log.getByRole("button", { name: /^More actions for Booking requested at/ }).click();
  await page.getByRole("menuitem", { name: "Retry" }).click();
  // Retry clears the seeded error; the new attempt may fail again (the address is unreachable)
  // before a poll sees "pending", so compare against the seeded state.
  await expect
    .poll(() => queryValue<string>(`SELECT status || ':' || coalesce(error, '') FROM webhook_delivery WHERE id = $1`, [`d-bad-${stamp}`]), { timeout: 15_000 })
    .not.toBe("failed:HTTP 500");

  // Delete, behind a confirm, goes back to the list.
  await page.getByRole("button", { name: "Delete webhook" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete webhook" }).click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
  expect(await queryValue<string>(`SELECT count(*)::text FROM webhook WHERE id = $1`, [hookId])).toBe("0");
  await execSql(`DELETE FROM webhook WHERE id = $1`, [orgHookId]);
});

test("webhooks: the old personal Webhooks page opens Settings > Integrations, read only for a member", async ({ page }) => {
  await signUpAs(page, "user", "Nora Member", "nohooks");
  await page.goto("/settings/webhooks");
  await expect(page).toHaveURL(/\/settings\/integrations$/);
  await expect(page.getByRole("link", { name: /New webhook/ })).toHaveCount(0);
  await page.goto("/settings/integrations/webhooks/new");
  await expect(page).toHaveURL(/\/home/);
});
