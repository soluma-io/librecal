import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AuditLog } from "@/features/audit/components/audit-log";
import { type SecurityTab, SecurityPage } from "@/features/audit/components/security-page";
import { loadAuditLogView } from "@/features/audit/server/load";
import { BlocklistSection } from "@/features/blocklist/components/blocklist-section";
import { loadBlocklistSection } from "@/features/blocklist/server/loader";
import { SsoSection } from "@/features/sso/components/sso-section";
import { loadSsoSection } from "@/features/sso/server/load";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("audit.meta"))("title") };
}

const PATH = "/admin/security";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Administration > Security (ADM-010, ADM-015, AUTH-007): tabs Audit log (`?tab=audit`, the
 * default), Blocklist (`?tab=blocklist`) and Single sign-on (`?tab=sso`). Each tab is a feature's
 * component and loader; the page lists the tabs that exist. Admins only.
 */
export default async function SecurityAdminPage({ searchParams }: PageProps<"/admin/security">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const db = getDb();
  const env = getEnv();
  const [t, tBlocklist, tSso, audit, blocklist, sso] = await Promise.all([
    getTranslations("audit.page"),
    getTranslations("blocklist.securityPage"),
    getTranslations("sso.section"),
    loadAuditLogView(db, admin, params),
    loadBlocklistSection(db, admin.id, params),
    loadSsoSection(db, { id: admin.id, role: admin.role ?? "user", name: admin.name, email: admin.email }, {
      appUrl: env.APP_URL,
      oidcOnly: env.OIDC_ONLY,
      sheet: one(params.sheet),
    }),
  ]);
  const tabs: SecurityTab[] = [
    ...(audit ? [{ key: "audit", label: t("tabs.audit"), content: <AuditLog data={audit} path={PATH} /> }] : []),
    { key: "blocklist", label: tBlocklist("tabs.blocklist"), content: <BlocklistSection data={blocklist} place={{ path: PATH, keep: { tab: "blocklist" } }} /> },
    { key: "sso", label: tSso("title"), content: <SsoSection data={sso} baseHref={`${PATH}?tab=sso`} /> },
  ];
  return <SecurityPage crumb={t("administration")} title={t("title")} tabs={tabs} />;
}
