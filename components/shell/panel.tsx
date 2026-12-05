import { Suspense } from "react";
import { getDb } from "@/db/client";
import { AppNav } from "@/features/dashboard/components/app-nav";
import type { AccountMenuProps } from "@/features/dashboard/components/shell-controls";
import type { NavSection } from "@/features/dashboard/nav";
import { getInstanceSettings } from "@/features/instance/server/service";
import { PanelHead } from "./panel-head";

/** The 256 px panel: the entity head, then the places. No foot: the account lives in the head's menu. */
export async function Panel({ sections, account }: { sections: NavSection[]; account: AccountMenuProps }) {
  const { appName } = await getInstanceSettings(getDb());
  return (
    <aside
      data-shell="panel"
      aria-label={appName}
      className="flex h-full w-[var(--shell-panel)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <PanelHead account={account} />
      <nav data-shell="nav" aria-label="Main" className="min-h-0 flex-1 overflow-y-auto p-2">
        <Suspense fallback={null}>
          <AppNav sections={sections} />
        </Suspense>
      </nav>
    </aside>
  );
}
