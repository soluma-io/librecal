import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import type { TeamPanel, TeamTabContext } from "@/features/teams/components/team-tabs";
import { listAttributes } from "../server/service";

/** The team page's Attributes tab: the team's attributes, by name and kind. */
export async function attributesTab({ db, actor, team }: TeamTabContext): Promise<TeamPanel> {
  const [t, attributes] = await Promise.all([getTranslations("teams.page.attributes"), listAttributes(db, actor, team.id)]);
  if (attributes.length === 0) return { content: <p className="text-sm text-muted-foreground">{t("empty")}</p> };
  return {
    content: (
      <ul aria-label={t("aria")}>
        {attributes.map((a) => (
          <li key={a.id} className="grid min-h-8 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border px-2 py-1.5 text-sm">
            <span className="truncate" title={a.name}>{a.name}</span>
            <Badge variant="chip">{t(`types.${a.type}`)}</Badge>
          </li>
        ))}
      </ul>
    ),
  };
}
