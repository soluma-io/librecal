import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AuditLog } from "@/features/audit/components/audit-log";
import { type SecurityTab, SecurityPage } from "@/features/audit/components/security-page";
import { loadAuditLogView } from "@/features/audit/server/load";
import { requireAdmin } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("audit.meta"))("title") };
}

const PATH = "/admin/security";

/**
 * Administration > Security (ADM-010): tabs Audit log (`?tab=audit`, the default), Blocklist
 * (`?tab=blocklist`) and Single sign-on (`?tab=sso`). Each tab is a feature's component and
 * loader; the page lists the tabs that exist. Admins only.
 */
export default async function SecurityAdminPage({ searchParams }: PageProps<"/admin/security">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const db = getDb();
  const [t, audit] = await Promise.all([getTranslations("audit.page"), loadAuditLogView(db, admin, params)]);
  const tabs: SecurityTab[] = [
    ...(audit ? [{ key: "audit", label: t("tabs.audit"), content: <AuditLog data={audit} path={PATH} /> }] : []),
  ];
  return <SecurityPage crumb={t("administration")} title={t("title")} tabs={tabs} />;
}
