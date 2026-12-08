import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AuditLog } from "@/features/audit/components/audit-log";
import { loadAuditLogView } from "@/features/audit/server/load";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { requireAdmin } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("audit-log") };
}

const PATH = "/settings/audit-log";

/** Settings > Audit log (ADM-010, admins): sign-ins and administrative changes, a wide table with its filters and CSV download. */
export default async function AuditLogSettingsPage({ searchParams }: PageProps<"/settings/audit-log">) {
  const admin = await requireAdmin();
  const audit = await loadAuditLogView(getDb(), admin, await searchParams);
  if (!audit) notFound();
  return (
    <SettingsFrame kind="list">
      <AuditLog data={audit} path={PATH} />
    </SettingsFrame>
  );
}
