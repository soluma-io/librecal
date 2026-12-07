import { useTranslations } from "next-intl";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Badge } from "@/components/ui/badge";
import { type AttributeDef, isSelectType } from "./attribute-draft";

/** Name, Key, Type, Options, the chevron; a phone keeps Name, Type and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_128px_16px] medium:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_128px_minmax(0,1.4fr)_16px]";
const WIDE = "max-medium:hidden";

/**
 * Team page > Attributes (rule 14's table in rule 13's column): the team's attributes in their
 * order. A row opens the attribute (`hrefFor`); New attribute, Import CSV and Export CSV are in
 * the top bar. Members' values are set on the Members tab.
 */
export function AttributesList({ attributes, hrefFor }: { attributes: readonly AttributeDef[]; hrefFor: (id: string) => string }) {
  const t = useTranslations("attributes");
  return (
    <ConfigSection id="attributes-heading" title={t("tab.title")} description={t("tab.description")}>
      <ConfigTable
        label={t("tab.tableLabel")}
        grid={GRID}
        columns={[
          { label: t("tab.columns.name") },
          { label: t("tab.columns.key"), className: WIDE },
          { label: t("tab.columns.type") },
          { label: t("tab.columns.options"), className: WIDE },
          { label: "" },
        ]}
        empty={attributes.length ? undefined : t("tab.empty")}
      >
        {attributes.map((a) => {
          const options = isSelectType(a.type) ? a.options.map((o) => o.value).join(", ") : "";
          return (
            <ConfigTableRow key={a.id} grid={GRID} href={hrefFor(a.id)} label={t("tab.open", { name: a.name })} data-testid={`attribute-row-${a.slug}`}>
              <ConfigCell title={a.name}>{a.name}</ConfigCell>
              <ConfigCell title={a.slug} className={`${WIDE} font-mono text-xs text-muted-foreground`}>
                {a.slug}
              </ConfigCell>
              <span role="cell" className="min-w-0">
                <Badge variant="chip">{t(`types.${a.type}`)}</Badge>
              </span>
              <ConfigCell title={options || undefined} className={WIDE}>
                {options}
              </ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
    </ConfigSection>
  );
}
