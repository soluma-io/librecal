import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { PASSWORD, resetRateLimits, waitForHydration } from "../../tests/e2e/helpers";
import { waitForEmailLink } from "../../tests/e2e/mailpit";

export const ROOT = path.resolve(__dirname, "../..");

/**
 * The demo host lives where it is mid-morning right now, so "today" on the dashboard has meetings
 * ahead in office hours whenever the script runs.
 */
const ZONES = [
  "Pacific/Honolulu", "America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Sao_Paulo",
  "Atlantic/Azores", "Europe/London", "Europe/Berlin", "Europe/Istanbul", "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata",
  "Asia/Dhaka", "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Pacific/Noumea", "Pacific/Auckland",
];
export function midMorningZone(now = Date.now()): string {
  const minutesOfDay = (tz: string) => {
    const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":").map(Number);
    return h * 60 + m;
  };
  // seed.ts books a 60 min slot three hours after "the next half hour, 20+ min away", and a 60 min
  // slot is only offered on the hour: skip zones where that half hour is not an hour.
  const seedable = (tz: string) => (Math.ceil((minutesOfDay(tz) + 20) / 30) * 30) % 60 === 0;
  const target = 10 * 60 + 30;
  const candidates = ZONES.filter(seedable);
  return (candidates.length ? candidates : ZONES).reduce((best, tz) => (Math.abs(minutesOfDay(tz) - target) < Math.abs(minutesOfDay(best) - target) ? tz : best));
}

export function seed(...args: string[]) {
  execFileSync("npx", ["tsx", "--env-file=.env", "scripts/screenshots/seed.ts", ...args], { cwd: ROOT, stdio: "inherit" });
}

export async function signUp(page: Page, name: string, email: string) {
  await resetRateLimits();
  await page.goto("/signup");
  await waitForHydration(page);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  await page.goto(await waitForEmailLink(email, /verify/i));
  await expect(page).toHaveURL(/\/dashboard/);
}
