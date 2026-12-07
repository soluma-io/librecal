import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { TeamPanel, TeamTabContext } from "@/features/teams/components/team-tabs";
import { listForms } from "../server/service";

/** The team page's Routing forms tab: the team's forms, each opening its editor. */
export async function teamFormsTab({ db, actor, team }: TeamTabContext): Promise<TeamPanel> {
  const [t, all] = await Promise.all([getTranslations("teams.page.forms"), listForms(db, actor)]);
  const forms = all.filter((f) => f.teamId === team.id);
  if (forms.length === 0) return { content: <p className="text-sm text-muted-foreground">{t("empty")}</p> };
  return {
    content: (
      <ul aria-label={t("aria")}>
        {forms.map((f) => (
          <li key={f.id} className="grid min-h-8 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border px-2 py-1.5 text-sm">
            <Link href={`/routing-forms/${f.id}`} className="truncate hover:underline" title={f.name}>
              {f.name}
            </Link>
            {f.disabled && <Badge variant="chip">{t("off")}</Badge>}
          </li>
        ))}
      </ul>
    ),
  };
}
