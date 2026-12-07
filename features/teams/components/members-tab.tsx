import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { listMembers } from "../server/service";
import type { TeamPanel, TeamTabContext } from "./team-tabs";

/** The team page's Members tab: who is in the team, and who manages it. */
export async function membersTab({ db, actor, team }: TeamTabContext): Promise<TeamPanel> {
  const [t, members] = await Promise.all([getTranslations("teams.page.members"), listMembers(db, actor, team.id)]);
  if (members.length === 0) return { content: <p className="text-sm text-muted-foreground">{t("empty")}</p> };
  const cols = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-2 medium:grid-cols-[150px_minmax(0,1fr)_90px]";
  return {
    content: (
      <section aria-label={t("aria")}>
        <div aria-hidden className={`${cols} hidden h-8 border-b border-border text-xs font-medium text-muted-foreground medium:grid`}>
          <span>{t("name")}</span>
          <span>{t("email")}</span>
          <span>{t("manager")}</span>
        </div>
        <ul>
          {members.map((m) => (
            <li key={m.userId} className={`${cols} min-h-8 border-b border-border py-1.5 text-sm`}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate" title={m.name}>{m.name}</span>
                <span className="truncate text-xs text-muted-foreground medium:hidden" title={m.email}>{m.email}</span>
              </span>
              <span className="hidden truncate text-muted-foreground medium:block" title={m.email}>{m.email}</span>
              <span>{m.isManager && <Badge variant="chip">{t("managerMark")}</Badge>}</span>
            </li>
          ))}
        </ul>
      </section>
    ),
  };
}
