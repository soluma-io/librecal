import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { editorSectionKeys, legacySection } from "@/features/event-types/editor/sections";
import { sessionActor } from "@/features/teams/server/actor";
import { getTeamEventType } from "@/features/teams/server/event-types";
import { orNotFound } from "@/features/teams/server/load";
import { requireUser } from "@/lib/auth/session";

/**
 * A team event type's own address opens its hosts (or a managed type's assignments): what it needs
 * first. An older link's `?section=` opens the section that holds those settings now; the rest of
 * its query (an open sheet) is kept.
 */
export default async function TeamEventTypeEditorIndex({ params, searchParams }: PageProps<"/teams/[id]/event-types/[eventTypeId]">) {
  const { id, eventTypeId } = await params;
  const user = await requireUser();
  const et = await orNotFound(getTeamEventType(getDb(), sessionActor(user), id, eventTypeId));
  const query = new URLSearchParams();
  let section: string | undefined;
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of [value].flat()) {
      if (v === undefined) continue;
      if (key === "section") section ??= v;
      else query.append(key, v);
    }
  }
  const managed = et.schedulingType === "managed";
  const landing = managed ? "assignment" : "hosts";
  const target = legacySection(section) ?? landing;
  // A section a team's editor hasn't (Recurring, or Hosts on a managed type) opens the landing one.
  const fits = editorSectionKeys({ kind: "team", managed }).includes(target);
  const rest = query.size ? `?${query}` : "";
  redirect(`/teams/${encodeURIComponent(id)}/event-types/${encodeURIComponent(eventTypeId)}/${fits ? target : landing}${rest}`);
}
