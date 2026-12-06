import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { initials } from "../overview";
import type { TeamRole } from "../roles";
import { RolePill } from "./team-cards";

export type MemberRow = {
  userId: string;
  name: string;
  email: string;
  role: TeamRole;
  /** Accepted bookings today and this week; admins only (the figures are theirs to see). */
  today?: number;
  week?: number;
};

/** Avatar, member, role, today, this week, ⋮. On a phone the figures sit under the name. */
export const MEMBER_ROW = "grid items-center gap-x-3 px-2 grid-cols-[28px_minmax(0,1fr)_auto_28px] medium:grid-cols-[28px_minmax(0,1fr)_120px_80px_80px_28px]";

/**
 * The Members tab's table: one bare row per member (R2). Each row's ⋮ comes from `menu`, which the
 * page's client side supplies (change role, remove, leave).
 */
export function MembersTable({
  members,
  selfId,
  menu,
}: {
  members: MemberRow[];
  selfId: string;
  menu: (member: MemberRow) => ReactNode;
}) {
  const t = useTranslations("teams.members");
  const showFigures = members.some((m) => m.today !== undefined);
  return (
    <section aria-label={t("aria")}>
      <div aria-hidden className={cn(MEMBER_ROW, "hidden h-8 border-b border-border text-xs font-medium text-muted-foreground medium:grid")}>
        <span />
        <span>{t("member")}</span>
        <span>{t("role")}</span>
        <span>{showFigures && t("today")}</span>
        <span>{showFigures && t("thisWeek")}</span>
        <span />
      </div>
      <ul>
        {members.map((m) => (
          <li key={m.userId} className={cn(MEMBER_ROW, "min-h-14 gap-y-1 border-b border-border py-2 medium:gap-y-0 medium:py-0")}>
            <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-medium">
              {initials(m.name)}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">
                {m.name}
                {m.userId === selfId && <span className="font-normal text-muted-foreground"> {t("you")}</span>}
              </span>
              <span className="truncate text-xs text-muted-foreground">{m.email}</span>
            </span>
            <span>
              <RolePill role={m.role} />
            </span>
            {m.today !== undefined && m.week !== undefined ? (
              <span className="col-span-3 col-start-2 row-start-2 flex gap-x-3 text-xs text-muted-foreground tabular-nums medium:contents medium:text-sm medium:text-foreground">
                <span>{t("todayCount", { count: m.today })}</span>
                <span>{t("weekCount", { count: m.week })}</span>
              </span>
            ) : (
              <>
                <span className="hidden medium:block" />
                <span className="hidden medium:block" />
              </>
            )}
            <span className="col-start-4 row-start-1 medium:col-start-auto medium:row-start-auto">{menu(m)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
