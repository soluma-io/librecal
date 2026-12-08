"use client";

import { AppWindow, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

type IntegrationsTab = "webhooks" | "apps";

/**
 * Settings > Integrations for an admin: tabs Webhooks and Apps, every one of them, to manage. The
 * server draws both lists; switching tabs needs no trip to the server.
 */
export function IntegrationsPage({ webhooks, apps }: { webhooks: ReactNode; apps: ReactNode }) {
  const t = useTranslations("integrations");
  const tabs: ConfigTab<IntegrationsTab>[] = [
    { id: "webhooks", label: t("tabs.webhooks"), icon: Webhook },
    { id: "apps", label: t("tabs.apps"), icon: AppWindow },
  ];
  const tab = useConfigTab(tabs);
  return (
    <SettingsFrame tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}>
      {tab === "apps" ? apps : webhooks}
    </SettingsFrame>
  );
}
