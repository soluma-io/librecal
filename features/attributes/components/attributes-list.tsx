import { Tags } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfigTable, ConfigTableRow, EmptyMark } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { EmptyState } from "@/components/shell/empty-state";
import { Badge } from "@/components/ui/badge";
import { type AttributeDef, isSelectType } from "./attribute-draft";

/** Name, Key, Type, Options, the chevron; a phone keeps Name, Type and the chevron. Every value wraps; none is cut. */
const GRID = "grid-cols-[minmax(0,1fr)_128px_16px] medium:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_128px_minmax(0,1.4fr)_16px]";
const WIDE = "max-medium:hidden";

/**
 * Team page > Attributes (rule 14's table in rule 13's column): the team's attributes in their
 * order. A row opens the attribute (`hrefFor`); "+ Attribute" is in the top bar, Import CSV and
 * Export CSV in its ⋮. Members' values are set on the Members tab.
 */
export function AttributesList({ attributes, hrefFor }: { attributes: readonly AttributeDef[]; hrefFor: (id: string) => string }) {
  const t = useTranslations("attributes");
  return (
    <ConfigSection id="attributes-heading" title={t("tab.title")} description={t("tab.description")}>
      {attributes.length === 0 ? (
        <EmptyState icon={Tags} title={t("tab.emptyTitle")}>
          {t("tab.empty")}
        </EmptyState>
      ) : (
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
        >
          {attributes.map((a) => {
            const options = isSelectType(a.type) ? a.options.map((o) => o.value).join(", ") : "";
            return (
              <ConfigTableRow key={a.id} grid={GRID} href={hrefFor(a.id)} label={t("tab.open", { name: a.name })} data-testid={`attribute-row-${a.slug}`}>
                <span role="cell" className="min-w-0 py-1.5 break-words">
                  {a.name}
                </span>
                <span role="cell" className={`${WIDE} min-w-0 py-1.5 font-mono text-xs break-all text-muted-foreground`}>
                  {a.slug}
                </span>
                <span role="cell" className="min-w-0">
                  <Badge variant="chip">{t(`types.${a.type}`)}</Badge>
                </span>
                <span role="cell" className={`${WIDE} min-w-0 py-1.5 break-words`}>
                  {options || <EmptyMark />}
                </span>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      )}
    </ConfigSection>
  );
}
