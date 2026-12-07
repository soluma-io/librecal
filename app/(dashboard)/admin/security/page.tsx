import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ConfigPage } from "@/components/config-page";
import { getDb } from "@/db/client";
import { SsoSection } from "@/features/sso/components/sso-section";
import { loadSsoSection } from "@/features/sso/server/load";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sso"))("security") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Administration / Security. For now one tab, Single sign-on (`?tab=sso`, AUTH-007); the section
 * is self-contained and moves with the settings rework. Admins only.
 */
export default async function SecurityAdminPage({ searchParams }: PageProps<"/admin/security">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const env = getEnv();
  const [t, tAdmin, data] = await Promise.all([
    getTranslations("sso"),
    getTranslations("admin"),
    loadSsoSection(getDb(), { id: admin.id, role: admin.role ?? "user", name: admin.name, email: admin.email }, {
      appUrl: env.APP_URL,
      oidcOnly: env.OIDC_ONLY,
      sheet: one(params.sheet),
    }),
  ]);
  return (
    <ConfigPage crumbs={[{ label: tAdmin("crumbs.administration") }, { label: t("security") }]} title={t("security")}>
      <SsoSection data={data} baseHref="/admin/security?tab=sso" />
    </ConfigPage>
  );
}
