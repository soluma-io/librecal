import { teamTabHref } from "@/features/teams/components/team-tabs";

/** A form page's view tabs after Questions, each its own `?tab=`. */
export type FormTab = "rules" | "responses" | "share";

/** Whose a form is: a person's own (`teamId` null) or a team's. */
type Owned = { id: string; teamId: string | null };

/**
 * Where a form is edited: a person's own under Routing forms, a team's under its team, so a team's
 * form never leaves the team.
 */
export function formHref(form: Owned, tab?: FormTab): string {
  const base = form.teamId === null ? `/routing-forms/${form.id}` : `/teams/${form.teamId}/routing-forms/${form.id}`;
  return tab ? `${base}?tab=${tab}` : base;
}

/** Where a new form is made: a person's own from Routing forms, a team's from its team. */
export const newFormHref = (teamId: string | null): string => (teamId === null ? "/routing-forms/new" : `/teams/${teamId}/routing-forms/new`);

/** The list a form is on: Routing forms, or its team page's Routing forms tab. */
export const formsListHref = (teamId: string | null): string => (teamId === null ? "/routing-forms" : teamTabHref(teamId, "routing-forms"));
