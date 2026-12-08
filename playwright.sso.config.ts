import { defineConfig, devices } from "@playwright/test";

/**
 * Single sign-on against a real identity provider: Keycloak (the numbered specs), or authentik
 * with SSO_LAB_IDP=authentik (authentik.spec.ts). tests/sso/lab.sh starts the identity provider,
 * PostgreSQL and the production server, then runs this config; CI does the same
 * (.github/workflows/ci.yml, job sso).
 */
const authentik = process.env.SSO_LAB_IDP === "authentik";

export default defineConfig({
  testDir: "./tests/sso",
  testMatch: authentik ? "authentik.spec.ts" : /\d\d-.+\.spec\.ts$/,
  globalSetup: authentik ? "./tests/sso/global-setup-authentik.ts" : "./tests/sso/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-sso" }]] : "list",
  use: {
    baseURL: process.env.APP_URL,
    trace: "retain-on-failure",
    // The lab's identity provider serves a certificate made for the run.
    ignoreHTTPSErrors: true,
    ...devices["Desktop Chrome"],
  },
});
