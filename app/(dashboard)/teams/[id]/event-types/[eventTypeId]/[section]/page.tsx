import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { teamEventTypeTarget } from "@/features/embed/targets";
import { AppsSection, WebhooksSection } from "@/features/event-types/editor/automation";
import { sectionLabelKey } from "@/features/event-types/editor/editor-nav-slot";
import { loadTeamEditor } from "@/features/event-types/editor/load";
import { editorBase, editorSectionKeys, isSectionKey, sectionHref } from "@/features/event-types/editor/sections";
import { durationsOf } from "@/features/event-types/server/service";
import { HostsPanel } from "@/features/teams/components/hosts-panel";
import { ManagedPanel } from "@/features/teams/components/managed-panel";
import { LOCKABLE_FIELDS, type LockableField } from "@/features/teams/schemas";
import { saveHostsAction, saveManagedAction } from "@/features/teams/server/actions";
import { sessionActor } from "@/features/teams/server/actor";
import { listMembers } from "@/features/teams/server/service";
import { webhooksCovering } from "@/features/webhooks/server/emit";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params }: PageProps<"/teams/[id]/event-types/[eventTypeId]/[section]">): Promise<Metadata> {
  const { id, eventTypeId, section } = await params;
  const editor = await loadTeamEditor(id, eventTypeId);
  const ts = await getTranslations("eventTypes.sections");
  if (!editor || !isSectionKey(section)) return {};
  return { title: `${editor.et.title} · ${ts(sectionLabelKey(section, { kind: "team", managed: editor.managed }))}` };
}

/**
 * One section of a team event type's editor. Its fields are in the layout's form; this page adds
 * the hosts (TEAM-004…007) or the assignments and locks (TEAM-008), the webhooks it reaches, and
 * the Embed sheet when the ⋮ opened it.
 */
export default async function TeamEventTypeSectionPage({ params, searchParams }: PageProps<"/teams/[id]/event-types/[eventTypeId]/[section]">) {
  const { id, eventTypeId, section } = await params;
  const editor = await loadTeamEditor(id, eventTypeId);
  if (!editor) notFound();
  const { user, team, et, managed } = editor;
  if (!isSectionKey(section) || !editorSectionKeys({ kind: "team", managed }).includes(section)) notFound();
  const query = await searchParams;
  const db = getDb();
  const embed = teamEventTypeTarget(team.slug, { slug: et.slug, title: et.title, durations: durationsOf(et), schedulingType: et.schedulingType });
  const sheet = first(query.embed) === `teamEventType:${eventTypeId}` && embed && (
    <EmbedSheet target={embed} closeHref={sectionHref(editorBase({ kind: "team", teamId: id, id: eventTypeId }), section)} />
  );

  let extra: React.ReactNode = null;
  if (section === "hosts" || section === "assignment") {
    const members = (await listMembers(db, sessionActor(user), id)).map((m) => ({ userId: m.userId, name: m.name }));
    extra =
      section === "assignment" ? (
        <ManagedPanel
          inEditor
          members={members}
          assignees={et.hosts.map((h) => h.userId)}
          lockedFields={et.lockedFields.filter((f): f is LockableField => f in LOCKABLE_FIELDS)}
          action={saveManagedAction.bind(null, id, eventTypeId)}
        />
      ) : (
        <HostsPanel
          inEditor
          members={members}
          initial={et.hosts.map((h) => ({ userId: h.userId, isFixed: h.isFixed, weight: h.weight, priority: h.priority }))}
          initialAssignAll={et.assignAllTeamMembers}
          windowDays={et.roundRobinWindowDays}
          roundRobin={et.schedulingType === "round_robin"}
          action={saveHostsAction.bind(null, id, eventTypeId)}
        />
      );
  } else if (section === "apps") {
    extra = <AppsSection connections={null} team />;
  } else if (section === "webhooks") {
    const hooks = await webhooksCovering(db, eventTypeId, user.id);
    extra = <WebhooksSection hooks={hooks} manageHref={user.role === "admin" ? `/settings/integrations?tab=webhooks&scope=event-type:${eventTypeId}` : null} />;
  }
  return (
    <>
      {extra}
      {sheet}
    </>
  );
}
