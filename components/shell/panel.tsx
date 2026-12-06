import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { AppNav } from "@/features/dashboard/components/app-nav";
import type { AccountMenuProps } from "@/features/dashboard/components/shell-controls";
import type { NavSection } from "@/features/dashboard/nav";
import type { ResolvedSettings } from "@/features/instance/defaults";
import { PanelHead } from "./panel-head";

/** The 256 px panel: the entity head, then the places. No foot: the account lives in the head's menu. */
export function Panel({ sections, account, settings }: { sections: NavSection[]; account: AccountMenuProps; settings: ResolvedSettings }) {
  const t = useTranslations("shell.chrome");
  return (
    <aside
      data-shell="panel"
      aria-label={settings.appName}
      className="flex h-full w-[var(--shell-panel)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <PanelHead account={account} settings={settings} />
      <nav data-shell="nav" aria-label={t("main")} className="min-h-0 flex-1 overflow-y-auto p-2">
        <Suspense fallback={null}>
          <AppNav sections={sections} />
        </Suspense>
      </nav>
    </aside>
  );
}
