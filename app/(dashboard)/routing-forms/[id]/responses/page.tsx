import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formHref } from "@/features/routing-forms/paths";
import { getManagedForm, RoutingError } from "@/features/routing-forms/server/service";
import { sessionActor } from "@/features/teams/server/actor";
import { requireUser } from "@/lib/auth/session";

/** The responses live on the form's Responses tab, under its team for a team's form. */
export default async function RoutingResponsesPage({ params }: PageProps<"/routing-forms/[id]/responses">) {
  const { id } = await params;
  const user = await requireUser();
  const form = await getManagedForm(getDb(), sessionActor(user), id).catch((error: unknown) => {
    if (error instanceof RoutingError) return { id, teamId: null };
    throw error;
  });
  redirect(formHref(form, "responses"));
}
