"use client";

import { KeyRound, ScrollText, ShieldBan } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfigPage } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

type SecurityTab = "audit" | "blocklist" | "sso";

/**
 * Administration / Security with the tabs Audit log (`?tab=audit`, the default) and Blocklist
 * (`?tab=blocklist`). A minimal frame so the blocklist section has a home; the audit log's page
 * replaces it. The server draws both tabs; switching needs no trip to the server.
 */
export function SecurityPage({ administration, audit, blocklist, sso }: { administration: string; audit: ReactNode; blocklist: ReactNode; sso: ReactNode }) {
  const t = useTranslations("blocklist.securityPage");
  const tSso = useTranslations("sso.section");
  const tabs: ConfigTab<SecurityTab>[] = [
    { id: "audit", label: t("tabs.audit"), icon: ScrollText },
    { id: "blocklist", label: t("tabs.blocklist"), icon: ShieldBan },
    { id: "sso", label: tSso("title"), icon: KeyRound },
  ];
  const tab = useConfigTab(tabs);
  return (
    <ConfigPage crumbs={[{ label: administration }, { label: t("title") }]} title={t("title")} tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}>
      {tab === "blocklist" ? blocklist : tab === "sso" ? sso : audit}
    </ConfigPage>
  );
}
