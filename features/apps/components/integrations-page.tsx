"use client";

import { AppWindow, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfigPage } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

type IntegrationsTab = "webhooks" | "apps";

/**
 * Administration / Integrations (rules 13 to 15): the path on the left, the title centred, the
 * icon tabs Webhooks and Apps centred under it, then one column. The server draws both lists;
 * switching tabs needs no trip to the server.
 */
export function IntegrationsPage({ webhooks, apps }: { webhooks: ReactNode; apps: ReactNode }) {
  const t = useTranslations("integrations");
  const tabs: ConfigTab<IntegrationsTab>[] = [
    { id: "webhooks", label: t("tabs.webhooks"), icon: Webhook },
    { id: "apps", label: t("tabs.apps"), icon: AppWindow },
  ];
  const tab = useConfigTab(tabs);
  return (
    <ConfigPage
      crumbs={[{ label: t("administration") }, { label: t("title") }]}
      title={t("title")}
      tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}
    >
      {tab === "apps" ? apps : webhooks}
    </ConfigPage>
  );
}
