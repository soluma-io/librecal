import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { InstallAppPage } from "@/features/apps/components/install-app-page";
import { API_SCOPES } from "@/lib/api/keys";
import { requireAdmin } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("integrations.app"))("newTitle") };
}

/** Administration / Integrations / New: install an app with a name and its scopes. */
export default async function InstallAppAdminPage() {
  await requireAdmin();
  return <InstallAppPage scopes={API_SCOPES} />;
}
