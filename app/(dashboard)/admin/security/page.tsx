import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { BlocklistSection } from "@/features/blocklist/components/blocklist-section";
import { SecurityPage } from "@/features/blocklist/components/security-page";
import { loadBlocklistSection } from "@/features/blocklist/server/loader";
import { requireAdmin } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("blocklist.securityPage"))("title") };
}

/** Administration / Security (ADM-010, ADM-015): tab Audit log and tab Blocklist. Admins only. */
export default async function SecurityAdminPage({ searchParams }: PageProps<"/admin/security">) {
  const admin = await requireAdmin();
  const [params, t, tAdmin] = await Promise.all([searchParams, getTranslations("blocklist.securityPage"), getTranslations("admin")]);
  const blocklist = await loadBlocklistSection(getDb(), admin.id, params);
  return (
    <SecurityPage
      administration={tAdmin("crumbs.administration")}
      audit={<p className="text-sm text-muted-foreground">{t("auditPlaceholder")}</p>}
      blocklist={<BlocklistSection data={blocklist} place={{ path: "/admin/security", keep: { tab: "blocklist" } }} />}
    />
  );
}
