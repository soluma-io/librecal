import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./lib/i18n/request.ts");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Single self-contained server for the Docker image (docs/03-architecture/self-hosting.md).
  output: "standalone",
  poweredByHeader: false,
  turbopack: { root: process.cwd() },
  serverExternalPackages: ["pg-boss", "pg", "nodemailer"],
  // Branding uploads (ADM-011) go through Server Actions: logos up to 1 MB plus multipart overhead.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  // Browsers and crawlers still ask for /favicon.ico directly; serve the instance's favicon.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/api/branding/favicon" }];
  },
  // Old addresses keep working (bookmarks, links in sent emails); the query string is carried over.
  // Old addresses (nothing that was bookmarked breaks). 0.14 moved Administration into Settings'
  // Organization group (Users, Access, Branding, Integrations), split Settings' tabs into pages
  // (Profile, Preferences, Security, Integrations) and gave admins every team on /teams. Before
  // that: Theme and Emails became Branding tabs and Platform became Sign-ups (0.12); Home was
  // /dashboard, Settings was /settings/profile and Calendars sat under Settings (before 0.13);
  // webhooks, API keys and their connect flow were personal settings (before 0.11); the audit log,
  // blocklist and single sign-on sat under Administration > Security before they had a Settings home.
  async redirects() {
    const tab = (value: string) => [{ type: "query" as const, key: "tab", value }];
    const moved = (source: string, destination: string, has?: ReturnType<typeof tab>) => ({ source, destination, permanent: false, ...(has && { has }) });
    return [
      moved("/dashboard", "/home"),
      moved("/settings/profile", "/settings"),
      moved("/settings/calendars", "/calendars"),
      moved("/settings/apps", "/settings/integrations"),
      moved("/settings/webhooks", "/settings/integrations"),
      moved("/settings/connect/:path*", "/settings/integrations"),
      moved("/settings", "/settings/preferences", tab("(region|appearance)")),
      moved("/settings", "/settings/security", tab("security")),
      moved("/settings", "/settings/integrations", tab("(integrations|apps)")),
      moved("/admin/users", "/settings/access", tab("(signups|security)")),
      moved("/admin", "/settings/users"),
      moved("/admin/users", "/settings/users"),
      moved("/admin/users/:id", "/settings/users/:id"),
      moved("/admin/platform", "/settings/access"),
      moved("/admin/teams", "/teams"),
      moved("/admin/theme", "/settings/branding?tab=theme"),
      moved("/admin/emails", "/settings/branding?tab=emails"),
      moved("/admin/branding", "/settings/branding"),
      moved("/admin/integrations", "/settings/integrations"),
      moved("/admin/integrations/:path*", "/settings/integrations/:path*"),
      moved("/admin/security", "/settings/access", tab("(blocklist|sso)")),
      moved("/admin/security", "/settings/audit-log"),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // X-Frame-Options cannot express an allow-list, so embed responses (?embed=1) rely on the
      // CSP frame-ancestors set per request in proxy.ts (EMB-005); everything else also gets DENY.
      { source: "/:path*", missing: [{ type: "query", key: "embed", value: "1" }], headers: [{ key: "X-Frame-Options", value: "DENY" }] },
    ];
  },
};

export default withNextIntl(nextConfig);
