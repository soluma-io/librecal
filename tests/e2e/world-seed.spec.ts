import { expect, test } from "@playwright/test";
import { closeWorldPool, seed, sql } from "./world";

/**
 * The organization seed (world.ts) is run by every spec that looks at the whole app, often several times on one
 * database (the layout check, then the screenshots for each set). Each run leaves one world, never a second copy
 * beside the first: one admin, one "Helpdesk sync", one Customer Success.
 */

test.describe.configure({ mode: "serial" });
test.afterAll(closeWorldPool);

const counts = async () => {
  const [row] = await sql<Record<string, string>>(`SELECT
    (SELECT count(*) FROM "user" WHERE name IN ('Dana Ortiz', 'Luis Vega', 'Ana Ruiz', 'Sam Lee', 'Ines Mora', 'Tom Ford')) AS people,
    (SELECT count(*) FROM app WHERE name IN ('Helpdesk sync', 'Reporting')) AS apps,
    (SELECT count(*) FROM team WHERE name IN ('Customer Success', 'Sales')) AS teams,
    (SELECT count(*) FROM webhook WHERE url = 'https://crm.example.com/hooks/meetpad') AS org_hooks,
    (SELECT count(*) FROM routing_form WHERE name IN ('Support intake', 'Project intake')) AS forms,
    (SELECT count(*) FROM payment WHERE expected_amount = 5000 AND amount = 4500) AS payments_to_review`);
  return Object.fromEntries(Object.entries(row!).map(([k, v]) => [k, Number(v)]));
};

test("seeding twice leaves one world", async ({ browser }) => {
  test.setTimeout(480_000);
  const first = await seed(browser);
  const once = await counts();
  expect(once).toEqual({ people: 6, apps: 2, teams: 2, org_hooks: 1, forms: 2, payments_to_review: 1 });
  const second = await seed(browser);
  expect(await counts()).toEqual(once);
  // The second world is a whole one, with its own rows, and its people keep their readable addresses.
  expect(second.team).not.toBe(first.team);
  expect(second.usernames).toEqual({ manager: "luis", member: "ana" });
  expect(await sql(`SELECT 1 FROM "user" WHERE id = $1`, [first.ids.admin])).toEqual([]);
});
