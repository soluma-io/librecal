"use client";

import { UserPlus, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfigPage } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";
import { SignupsTab, type SignupsTabProps, useSignupsSettings } from "@/features/instance/components/signups-tab";

type UsersTab = "users" | "signups";

/**
 * Administration / Users (rules 14 and 15): the accounts list, and Sign-ups (who may make an
 * account, how they sign in, what a new account starts with). The list is drawn by the server;
 * Sign-ups saves on change, and the page holds its values so switching tabs keeps them.
 */
export function UsersPage({ list, signups }: { list: ReactNode; signups: SignupsTabProps }) {
  const t = useTranslations("admin");
  const form = useSignupsSettings(signups.settings);
  const tabs: ConfigTab<UsersTab>[] = [
    { id: "users", label: t("users.tabs.users"), icon: Users },
    { id: "signups", label: t("users.tabs.signups"), icon: UserPlus, invalid: Object.keys(form.errors).length > 0 },
  ];
  const tab = useConfigTab(tabs);
  return (
    <ConfigPage crumbs={[{ label: t("crumbs.administration") }, { label: t("users.title") }]} title={t("users.title")} tabs={<ConfigTabs label={t("users.title")} tabs={tabs} current={tab} />}>
      {tab === "users" ? list : <SignupsTab form={form} {...signups} />}
    </ConfigPage>
  );
}
