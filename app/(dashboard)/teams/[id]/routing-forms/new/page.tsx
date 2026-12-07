import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { NewRoutingFormView } from "@/features/routing-forms/components/form-page";
import { teamEditorPlace } from "@/features/schedules/components/team-schedules-tab";
import { loadManagedTeam, orFormNotFound } from "@/features/routing-forms/server/page";
import { sessionActor } from "@/features/teams/server/actor";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.newPage");
  return { title: t("title") };
}

/** A new routing form of the team, for an admin or one of its managers; anyone else gets the 404 page. */
export default async function NewTeamRoutingFormPage({ params }: PageProps<"/teams/[id]/routing-forms/new">) {
  const { id } = await params;
  const user = await requireUser();
  const db = getDb();
  const managed = await orFormNotFound(loadManagedTeam(db, sessionActor(user), id));
  return <NewRoutingFormView db={db} userId={user.id} teamId={managed.team.id} place={await teamEditorPlace(managed.viewer, managed.team, "routing-forms")} />;
}
