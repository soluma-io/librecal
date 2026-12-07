"use client";

import { AppWindow, CalendarCog, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfigPage } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

type IntegrationsTab = "webhooks" | "apps" | "calendars";

/**
 * Administration / Integrations (rules 13 to 15): the path on the left, the title centred, the
 * icon tabs Webhooks, Apps and Calendars (INT-020) centred under it, then one column. The server draws every list;
 * switching tabs needs no trip to the server.
 */
export function IntegrationsPage({ webhooks, apps, calendars }: { webhooks: ReactNode; apps: ReactNode; calendars: ReactNode }) {
  const t = useTranslations("integrations");
  const tabs: ConfigTab<IntegrationsTab>[] = [
    { id: "webhooks", label: t("tabs.webhooks"), icon: Webhook },
    { id: "apps", label: t("tabs.apps"), icon: AppWindow },
    { id: "calendars", label: t("tabs.calendars"), icon: CalendarCog },
  ];
  const tab = useConfigTab(tabs);
  return (
    <ConfigPage
      crumbs={[{ label: t("administration") }, { label: t("title") }]}
      title={t("title")}
      tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}
    >
      {tab === "apps" ? apps : tab === "calendars" ? calendars : webhooks}
    </ConfigPage>
  );
}
