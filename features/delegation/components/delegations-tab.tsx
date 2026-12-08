import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Button } from "@/components/ui/button";
import type { DelegationView } from "../server/service";

/** Domain, Provider, Client, Status, People, Last check, the chevron; a phone keeps Domain, Status and the chevron. */
const GRID =
  "grid-cols-[minmax(0,1fr)_88px_16px] medium:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)_88px_64px_minmax(0,0.9fr)_16px]";
const WIDE = "max-medium:hidden";

export const DELEGATIONS_HREF = "/settings/integrations?tab=calendars";
export const NEW_DELEGATION_HREF = `${DELEGATIONS_HREF}&sheet=new`;
export const delegationHref = (id: string) => `${DELEGATIONS_HREF}&sheet=${encodeURIComponent(id)}`;

/**
 * Administration > Integrations > Calendars (INT-020): one delegation per provider and email
 * domain, through which everyone with an address in the domain has their work calendar
 * connected. A row opens its sheet; "Add delegation" sits at the column's foot. No key is ever
 * shown, only the client it belongs to. `when` writes a time in the viewer's language and zone;
 * `text` translates the English error the server stored.
 */
export async function DelegationsTab({ delegations, when, text }: {
  delegations: readonly DelegationView[]; when: (at: Date) => string; text: (english: string) => string;
}) {
  const t = await getTranslations("integrations.delegations");
  // A delegation that is on but failing: its error said in full under the table.
  const failures = delegations.flatMap((d) => (d.enabled && d.lastError ? [{ d, error: d.lastError }] : []));
  return (
    <ConfigSection id="delegations-heading" title={t("title")} description={t("description")}>
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[
          { label: t("columns.domain") },
          { label: t("columns.provider"), className: WIDE },
          { label: t("columns.client"), className: WIDE },
          { label: t("columns.status") },
          { label: t("columns.people"), className: WIDE },
          { label: t("columns.lastCheck"), className: WIDE },
          { label: "" },
        ]}
        empty={delegations.length ? undefined : t("empty")}
      >
        {delegations.map((d) => {
          const status = !d.enabled ? t("status.off") : d.lastError ? t("status.error") : t("status.on");
          const people = d.failing ? t("peopleFailing", { people: d.people, failing: d.failing }) : String(d.people);
          return (
            <ConfigTableRow
              key={d.id}
              grid={GRID}
              href={delegationHref(d.id)}
              label={t("open", { domain: d.domain })}
              data-testid={`delegation-row-${d.domain}-${d.provider}`}
            >
              <ConfigCell title={d.domain}>{d.domain}</ConfigCell>
              <ConfigCell className={`${WIDE} text-muted-foreground`}>{t(`providers.${d.provider}`)}</ConfigCell>
              <ConfigCell title={d.clientLabel} className={`${WIDE} font-mono text-xs text-muted-foreground`}>
                {d.clientLabel}
              </ConfigCell>
              <ConfigCell
                title={d.lastError ? text(d.lastError) : undefined}
                className={d.enabled && d.lastError ? "text-attention" : d.enabled ? undefined : "text-muted-foreground"}
              >
                {status}
              </ConfigCell>
              <ConfigCell className={`${WIDE} tabular-nums ${d.failing ? "text-attention" : "text-muted-foreground"}`}>{people}</ConfigCell>
              <ConfigCell className={`${WIDE} tabular-nums text-muted-foreground`}>
                {d.lastCheckedAt ? when(d.lastCheckedAt) : t("never")}
              </ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
      {failures.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-attention">
          {failures.map(({ d, error }) => (
            <li key={d.id}>{t("lastErrorOf", { domain: d.domain, provider: t(`providers.${d.provider}`), error: text(error) })}</li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button asChild variant="outline" className="h-8 font-normal max-medium:h-10">
          <Link href={NEW_DELEGATION_HREF} scroll={false}>
            <Plus aria-hidden />
            {t("add")}
          </Link>
        </Button>
      </div>
    </ConfigSection>
  );
}
