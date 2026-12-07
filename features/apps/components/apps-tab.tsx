import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Button } from "@/components/ui/button";
import type { InstalledApp } from "../server/service";

/** Name, Scopes, Last used, the chevron; a phone keeps Name, Last used and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_96px_16px] medium:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_150px_16px]";
const WIDE = "max-medium:hidden";
export const INSTALL_APP_HREF = "/settings/integrations/apps/new";
export const appHref = (id: string) => `/settings/integrations/apps/${id}`;

/**
 * Administration > Integrations > Apps (rule 14's list): the installed apps with their scopes and
 * when each last acted, "Install app" at the column's foot. A row opens the app's page.
 * `when` writes a time in the viewer's language and zone.
 */
export async function AppsTab({ apps, when }: { apps: readonly InstalledApp[]; when: (at: Date) => string }) {
  const t = await getTranslations("integrations.apps");
  return (
    <ConfigSection id="apps-heading" title={t("title")} description={t("description")}>
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[
          { label: t("columns.name") },
          { label: t("columns.scopes"), className: WIDE },
          { label: t("columns.lastUsed") },
          { label: "" },
        ]}
        empty={apps.length ? undefined : t("empty")}
      >
        {apps.map((app) => {
          const scopes = app.scopes.join(", ");
          return (
            <ConfigTableRow
              key={app.id}
              grid={GRID}
              href={appHref(app.id)}
              label={t("open", { name: app.name })}
              data-testid={`app-row-${app.id}`}
            >
              <ConfigCell title={app.name}>{app.name}</ConfigCell>
              <ConfigCell title={scopes} className={`${WIDE} font-mono text-xs text-muted-foreground`}>
                {scopes}
              </ConfigCell>
              <ConfigCell className="tabular-nums text-muted-foreground">
                {app.lastUsedAt ? when(app.lastUsedAt) : t("never")}
              </ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
      <div className="flex justify-end">
        <Button asChild variant="outline" className="h-8 font-normal max-medium:h-10">
          <Link href={INSTALL_APP_HREF}>
            <Plus aria-hidden />
            {t("install")}
          </Link>
        </Button>
      </div>
    </ConfigSection>
  );
}
