import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfigTable, Initials } from "@/components/config-list";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/** One person in the team, as the Members tab shows them. */
export type MemberView = {
  userId: string;
  name: string;
  email: string;
  isManager: boolean;
  /** Their attribute values, in the team's attribute order: each attribute they have a value for. */
  attributes: { name: string; value: string }[];
};

/**
 * Name, Email, Manager, (Attributes,) ⋮. On a phone the email sits under the name and the
 * attributes are left to their sheet.
 */
const GRID = "grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[150px_minmax(0,1fr)_72px_28px]";
const GRID_ATTRIBUTES = "grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[150px_minmax(0,1fr)_72px_minmax(0,1fr)_28px]";
const WIDE = "max-medium:hidden";

/**
 * The Members tab's table (rule 14): a header row, rows 32 high split by a light line, the text
 * cut with a tooltip. A row is not a link (a team member has no page of their own here); its ⋮
 * comes from `menu`, which the panel supplies for the viewer.
 */
export function MembersTable({
  members,
  selfId,
  showAttributes,
  menu,
}: {
  members: MemberView[];
  selfId: string;
  /** The team has attributes: their values get a column. */
  showAttributes: boolean;
  menu: (member: MemberView) => ReactNode;
}) {
  const t = useTranslations("teamMembers.tab");
  const grid = showAttributes ? GRID_ATTRIBUTES : GRID;
  return (
    <ConfigTable
      label={t("tableLabel")}
      grid={grid}
      columns={[
        { label: t("columns.name") },
        { label: t("columns.email"), className: WIDE },
        { label: t("columns.manager") },
        ...(showAttributes ? [{ label: t("columns.attributes"), className: WIDE }] : []),
        { label: "" },
      ]}
      empty={members.length ? undefined : t("empty")}
    >
      {members.map((m) => {
        const values = m.attributes.map((a) => `${a.name}: ${a.value}`).join("; ");
        return (
          <div
            key={m.userId}
            role="row"
            data-testid={`member-${m.userId}`}
            className={cn("grid min-h-8 items-center gap-3 border-b border-border px-2 py-1 pointer-coarse:min-h-11", grid)}
          >
            <span role="cell" className="flex min-w-0 items-center gap-2">
              <Initials name={m.name} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate" title={m.name}>
                  {m.name}
                  {m.userId === selfId && <span className="text-muted-foreground"> {t("you")}</span>}
                </span>
                <span className="truncate text-xs text-muted-foreground medium:hidden" title={m.email}>
                  {m.email}
                </span>
              </span>
            </span>
            <span role="cell" className={cn("min-w-0 truncate text-muted-foreground", WIDE)} title={m.email}>
              {m.email}
            </span>
            <span role="cell">{m.isManager && <Badge variant="chip">{t("managerMark")}</Badge>}</span>
            {showAttributes && (
              <span role="cell" className={cn("min-w-0 truncate", WIDE)} title={values || undefined}>
                {values}
              </span>
            )}
            <span role="cell" className="flex justify-end">
              {menu(m)}
            </span>
          </div>
        );
      })}
    </ConfigTable>
  );
}
