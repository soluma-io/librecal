import { Plus } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import Link from "next/link";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SSO_SHEET_NEW, ssoHref, ssoProviderSheet } from "../hrefs";
import type { SsoSectionData } from "../server/load";
import { SsoProviderSheet } from "./sso-provider-sheet";

/** Name, Domains, Entity ID, Created, the chevron; a phone keeps Name, Created and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_96px_16px] medium:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_110px_16px]";
const WIDE = "max-medium:hidden";

/**
 * Single sign-on (AUTH-007, ADR-0020): the SAML identity providers, "Add provider" at the column's
 * foot, a row opening the provider's sheet. Self-contained so any admin page can hold it:
 * `baseHref` is that page's address, onto which the section adds its `sheet` parameter.
 */
export async function SsoSection({ data, baseHref }: { data: SsoSectionData; baseHref: string }) {
  const [t, format] = await Promise.all([getTranslations("sso.section"), getFormatter()]);
  return (
    <>
      <ConfigSection id="sso-heading" title={t("title")} description={t("description")}>
        {data.oidcOnly && (
          <Alert>
            <AlertDescription>{t("oidcOnly")}</AlertDescription>
          </Alert>
        )}
        <ConfigTable
          label={t("tableLabel")}
          grid={GRID}
          columns={[
            { label: t("columns.name") },
            { label: t("columns.domains"), className: WIDE },
            { label: t("columns.entityId"), className: WIDE },
            { label: t("columns.created") },
            { label: "" },
          ]}
          empty={data.providers.length ? undefined : t("empty")}
        >
          {data.providers.map((provider) => {
            const domains = provider.domains.join(", ");
            return (
              <ConfigTableRow
                key={provider.providerId}
                grid={GRID}
                href={ssoHref(baseHref, ssoProviderSheet(provider.providerId))}
                label={t("open", { name: provider.name })}
                data-testid={`sso-row-${provider.providerId}`}
              >
                <ConfigCell title={provider.name}>{provider.name}</ConfigCell>
                <ConfigCell title={domains} className={WIDE}>
                  {domains}
                </ConfigCell>
                <ConfigCell title={provider.idp.entityId} className={`${WIDE} font-mono text-xs text-muted-foreground`}>
                  {provider.idp.entityId}
                </ConfigCell>
                <ConfigCell className="tabular-nums text-muted-foreground">{format.dateTime(provider.createdAt, { dateStyle: "medium" })}</ConfigCell>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
        <div className="flex justify-end">
          <Button asChild variant="outline" className="h-8 font-normal max-medium:h-10">
            <Link href={ssoHref(baseHref, SSO_SHEET_NEW)} scroll={false}>
              <Plus aria-hidden />
              {t("add")}
            </Link>
          </Button>
        </div>
      </ConfigSection>
      {data.sheet && (
        <SsoProviderSheet
          key={data.sheet.kind === "new" ? "new" : data.sheet.provider.providerId}
          sheet={data.sheet}
          closeHref={ssoHref(baseHref)}
        />
      )}
    </>
  );
}
