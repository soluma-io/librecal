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
 * One section of a team event type's editor. Its fields, and the hosts (TEAM-004…007) or the
 * assignments and locks (TEAM-008), are in the layout; this page adds the apps, the webhooks it
 * reaches, and the Embed sheet when the ⋮ opened it.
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

  // The hosts and assignments are drawn by the layout, so their edits outlive this page.
  let extra: React.ReactNode = null;
  if (section === "apps") {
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
