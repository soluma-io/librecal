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
  // Administration's old pages (rule 15): Theme and Emails are tabs of Branding; Platform's sign-up
  // settings are Users' Sign-ups tab (its landing page text and sign-in notice are Branding's Pages tab);
  // the Overview's counts are on Users' filters. Before 0.13 Home was /dashboard, Settings was
  // /settings/profile and Calendars sat under Settings; before 0.11 webhooks, API keys and their connect
  // flow were personal settings, and what is left of them is Settings' read-only Integrations tab.
  async redirects() {
    return [
      { source: "/dashboard", destination: "/home", permanent: false },
      { source: "/settings/profile", destination: "/settings", permanent: false },
      { source: "/settings/calendars", destination: "/calendars", permanent: false },
      { source: "/settings/apps", destination: "/settings?tab=integrations", permanent: false },
      { source: "/settings/webhooks", destination: "/settings?tab=integrations", permanent: false },
      { source: "/settings/connect/:path*", destination: "/settings?tab=integrations", permanent: false },
      { source: "/admin", destination: "/admin/users", permanent: false },
      { source: "/admin/theme", destination: "/admin/branding?tab=theme", permanent: false },
      { source: "/admin/emails", destination: "/admin/branding?tab=emails", permanent: false },
      { source: "/admin/platform", destination: "/admin/users?tab=signups", permanent: false },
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
