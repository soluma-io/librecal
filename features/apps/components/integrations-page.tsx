"use client";

import { AppWindow, CalendarCog, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

type IntegrationsTab = "webhooks" | "apps" | "calendars";

/**
 * Settings > Integrations for an admin: tabs Webhooks, Apps and Calendars (INT-020), every one of
 * them, to manage. The server draws every list; switching tabs needs no trip to the server.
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
    // Webhooks is a list you search and filter; Apps and Calendars are a few records each beside
    // their description, so they sit in the form column (docs/04-development/ui-shell.md, kinds).
    <SettingsFrame kind={tab === "webhooks" ? "list" : "form"} tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}>
      {tab === "apps" ? apps : tab === "calendars" ? calendars : webhooks}
    </SettingsFrame>
  );
}
