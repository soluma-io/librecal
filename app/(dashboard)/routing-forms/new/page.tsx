import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { ROUTING_FORM_ID, RoutingFormBuilder } from "@/features/routing-forms/components/routing-form-builder";
import { DEFAULT_ROUTING_FORM } from "@/features/routing-forms/schemas";
import { createRoutingFormAction } from "@/features/routing-forms/server/actions";
import { listEventTypeOptions, listManageableTeams } from "@/features/routing-forms/server/service";
import { teamTabHref } from "@/features/teams/components/team-tabs";
import { requireUser } from "@/lib/auth/session";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.newPage");
  return { title: t("title") };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * A new routing form. From Routing forms it is the person's own; from a team page's Routing forms
 * tab (`?team=`) it is that team's, for someone who runs the team. Anyone else asking for a team
 * gets the 404 page.
 */
export default async function NewRoutingFormPage({ searchParams }: PageProps<"/routing-forms/new">) {
  const [t, index] = await Promise.all([getTranslations("routingForms.newPage"), getTranslations("routingForms.index")]);
  const teamId = first((await searchParams).team) ?? null;
  const user = await requireUser();
  const db = getDb();
  const team = teamId === null ? null : ((await listManageableTeams(db, sessionActor(user))).find((t) => t.id === teamId) ?? notFound());
  const ownerKey = team?.id ?? "personal";
  const eventTypes = await listEventTypeOptions(db, { userId: user.id, teamId: team?.id ?? null });

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="event-types"
        title={index("title")}
        crumbs={team ? [{ label: team.name, href: teamTabHref(team.id, "routing-forms") }, { label: t("crumb") }] : [{ label: t("crumb") }]}
        actions={
          <Button type="submit" form={ROUTING_FORM_ID} size="bar">
            <BarLabel>{t("create")}</BarLabel>
          </Button>
        }
      />
      <RoutingFormBuilder
        view="all"
        initial={DEFAULT_ROUTING_FORM}
        ownerKey={ownerKey}
        eventTypesByOwner={{ [ownerKey]: eventTypes }}
        action={createRoutingFormAction.bind(null, team?.id ?? null)}
      />
    </div>
  );
}
