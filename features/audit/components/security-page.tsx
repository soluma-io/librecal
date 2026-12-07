"use client";

import { Ban, KeyRound, type LucideIcon, ScrollText, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { ConfigTopBar } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";

/** One tab of Administration > Security: its `?tab=` key, its label, and what it shows. */
export type SecurityTab = { key: string; label: string; content: ReactNode };

/** Each tab's glyph by key (icons can't cross from the server page); a new tab adds its key here. */
const TAB_ICONS: Record<string, LucideIcon> = { audit: ScrollText, blocklist: Ban, sso: KeyRound };

/**
 * Administration > Security: the top bar, the icon tabs (only the tabs the page passes, the first
 * is the default), then the picked tab at the full width of the page: the audit log is a wide
 * table, not a settings column.
 */
export function SecurityPage({ crumb, title, tabs }: { crumb: string; title: string; tabs: SecurityTab[] }) {
  const configTabs: ConfigTab[] = tabs.map((t) => ({ id: t.key, label: t.label, icon: TAB_ICONS[t.key] ?? ShieldCheck }));
  const current = useConfigTab(configTabs);
  return (
    <div className="flex flex-1 flex-col">
      <ConfigTopBar crumbs={[{ label: crumb }, { label: title }]} title={title} />
      <ConfigTabs label={title} tabs={configTabs} current={current} />
      <div className="flex w-full min-w-0 flex-col gap-4 px-4 pt-4 pb-20 medium:px-6">{tabs.find((t) => t.key === current)?.content}</div>
    </div>
  );
}
