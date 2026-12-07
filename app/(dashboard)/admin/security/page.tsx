import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { BlocklistSection } from "@/features/blocklist/components/blocklist-section";
import { SecurityPage } from "@/features/blocklist/components/security-page";
import { loadBlocklistSection } from "@/features/blocklist/server/loader";
import { SsoSection } from "@/features/sso/components/sso-section";
import { loadSsoSection } from "@/features/sso/server/load";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("blocklist.securityPage"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Administration / Security (ADM-010, ADM-015, AUTH-007): tabs Audit log, Blocklist and Single sign-on. Admins only. */
export default async function SecurityAdminPage({ searchParams }: PageProps<"/admin/security">) {
  const admin = await requireAdmin();
  const env = getEnv();
  const db = getDb();
  const params = await searchParams;
  const [t, tAdmin, blocklist, sso] = await Promise.all([
    getTranslations("blocklist.securityPage"),
    getTranslations("admin"),
    loadBlocklistSection(db, admin.id, params),
    loadSsoSection(db, { id: admin.id, role: admin.role ?? "user", name: admin.name, email: admin.email }, {
      appUrl: env.APP_URL,
      oidcOnly: env.OIDC_ONLY,
      sheet: one(params.sheet),
    }),
  ]);
  return (
    <SecurityPage
      administration={tAdmin("crumbs.administration")}
      audit={<p className="text-sm text-muted-foreground">{t("auditPlaceholder")}</p>}
      blocklist={<BlocklistSection data={blocklist} place={{ path: "/admin/security", keep: { tab: "blocklist" } }} />}
      sso={<SsoSection data={sso} baseHref="/admin/security?tab=sso" />}
    />
  );
}
