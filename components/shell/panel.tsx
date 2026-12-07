import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { AppNav, SettingsRow } from "@/features/dashboard/components/app-nav";
import type { NavNode } from "@/features/dashboard/nav";
import type { ResolvedSettings } from "@/features/instance/defaults";
import { cn } from "@/lib/cn";
import { type PanelAccount, PanelHead } from "./panel-head";

/**
 * The sidebar (layout standard A): A1 the app and the person's picture, A2 the places, A3 Settings pinned
 * to the bottom under a hairline. `rail`: the copy beside the page, which folds to a 64 px column of
 * icons between 1024 and 1279 px; the drawer's copy is always full.
 */
export function Panel({ nodes, settingsNode, account, settings, rail = false }: {
  nodes: NavNode[]; settingsNode: NavNode; account: PanelAccount; settings: ResolvedSettings; rail?: boolean;
}) {
  const t = useTranslations("shell.chrome");
  return (
    <aside
      data-shell="panel"
      data-rail={rail || undefined}
      aria-label={settings.appName}
      className={cn(
        "group/panel flex h-full w-[var(--shell-panel)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground",
        rail && "wide:max-full:w-16",
      )}
    >
      <PanelHead account={account} settings={settings} />
      <nav data-shell="nav" aria-label={t("main")} className="min-h-0 flex-1 overflow-y-auto py-2">
        <Suspense fallback={null}>
          <AppNav nodes={nodes} />
        </Suspense>
      </nav>
      <div data-shell="panel-foot" className="shrink-0 border-t border-sidebar-border py-2">
        <Suspense fallback={null}>
          <SettingsRow node={settingsNode} />
        </Suspense>
      </div>
    </aside>
  );
}
