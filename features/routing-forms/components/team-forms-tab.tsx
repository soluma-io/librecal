import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import type { DbOrTx } from "@/db/client";
import type { TeamPanel, TeamTabContext } from "@/features/teams/components/team-tabs";
import { requireTeamFor, type TeamActor } from "@/features/teams/server/actor";
import { requestTime } from "@/lib/clock";
import { loadRoutingOverview } from "../server/overview";
import { FormsTable, formsOf } from "./forms-table";

/** Where a new form of this team is made: the form editor, owned by the team. */
export const newTeamFormHref = (teamId: string) => `/routing-forms/new?team=${encodeURIComponent(teamId)}`;

/**
 * A team's routing forms with their routes and 30 days of responses, for someone who runs the
 * team (an admin, or one of its managers). Anyone else is refused before a form is read.
 */
export async function loadTeamForms(db: DbOrTx, actor: TeamActor, teamId: string, now: number) {
  await requireTeamFor(db, actor, teamId, "manage");
  return formsOf(await loadRoutingOverview(db, actor, now), teamId);
}

/** The team page's Routing forms tab: the team's forms (a row opens the form), New form in the top bar. */
export async function teamFormsTab({ db, actor, team, appUrl }: TeamTabContext): Promise<TeamPanel> {
  const [t, { forms, titles, trend }] = await Promise.all([getTranslations("routingForms.team"), loadTeamForms(db, actor, team.id, requestTime())]);
  return {
    content:
      forms.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <FormsTable forms={forms} titles={titles} trend={trend} appUrl={appUrl} label={t("label", { team: team.name })} />
      ),
    actions: {
      "new-form": (
        <Button asChild size="bar">
          <Link href={newTeamFormHref(team.id)}>
            <Plus aria-hidden />
            <BarLabel>{t("new")}</BarLabel>
          </Link>
        </Button>
      ),
    },
  };
}
