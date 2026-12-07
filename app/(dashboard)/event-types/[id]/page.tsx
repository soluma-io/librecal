import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Banner } from "@/components/banner";
import { PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { LOCKABLE_LABELS, type LockableField } from "@/features/teams/schemas";
import { managedParentOf } from "@/features/teams/server/event-types";
import { getDb } from "@/db/client";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { eventTypeTarget } from "@/features/embed/targets";
import {
  EditorMenu,
  EditorProvider,
  EventTypeFormView,
  SaveButton,
  SectionNav,
  UnsavedStatus,
} from "@/features/event-types/components/event-type-form";
import { SectionLayout } from "@/components/section-layout";
import { editorSections, resolveSection } from "@/features/event-types/components/editor-sections";
import { saveEventTypeAction, deleteEventTypeAction, duplicateEventTypeAction } from "@/features/event-types/server/actions";
import { eventTypeToForm } from "@/features/event-types/form-input";
import { PrivateLinksPanel } from "@/features/event-types/components/private-links-panel";
import { listPrivateLinks } from "@/features/event-types/server/private-links";
import { durationsOf, getEventType } from "@/features/event-types/server/service";
import { WorkflowsPanel } from "@/features/workflows/components/workflows-panel";
import { listWorkflows } from "@/features/workflows/server/service";
import { requestTime } from "@/lib/clock";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { calendarName } from "@/features/calendars/components/display";
import { requestFeedName } from "@/features/calendars/server/feed-name";
import { getEventTypeCalendars, listConnections } from "@/features/calendars/server/connections";
import { listSchedules } from "@/features/schedules/server/service";
import { paymentsAvailable } from "@/features/payments/server/config";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("eventTypes.editor");
  return { title: t("editTitle") };
}

async function calendarProps(userId: string) {
  const [connections, feedName] = await Promise.all([listConnections(getDb(), userId), requestFeedName()]);
  return {
    calendars: connections.flatMap((c) =>
      c.calendars.map((cal) => ({ id: cal.id, name: calendarName(feedName, cal.name), account: c.label, readOnly: cal.readOnly })),
    ),
    connectedProviders: connections.filter((c) => !c.invalid).map((c) => c.provider),
  };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function EditEventTypePage({ params, searchParams }: PageProps<"/event-types/[id]">) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requireUser();
  const t = await getTranslations("eventTypes");
  const db = getDb();
  const [et, schedules, calendars] = await Promise.all([
    getEventType(db, user.id, id),
    listSchedules(db, user.id),
    calendarProps(user.id),
  ]);
  if (!et) notFound();
  const [calendarSettings, workflows, links, parent, payments] = await Promise.all([
    getEventTypeCalendars(db, id),
    listWorkflows(db, user.id, id),
    listPrivateLinks(db, cipherFromEnv(getEnv()), user.id, id),
    et.parentId ? managedParentOf(db, et.parentId) : null,
    paymentsAvailable(db, getEnv()),
  ]);
  const now = requestTime();
  const appUrl = getEnv().APP_URL;
  const profileUrl = `${appUrl}/${user.username ?? "username"}`;
  const embed = eventTypeTarget(user.username, { slug: et.slug, title: et.title, durations: durationsOf(et) });

  const sections = editorSections({ team: false, isNew: false }, (key) => t(`sections.${key}`));
  const section = resolveSection(first(query.section), sections);
  const basePath = `/event-types/${id}`;
  const sectionQuery = section === sections[0]!.key ? "" : `?section=${section}`;

  return (
    <EditorProvider>
      <ShellView sheet={first(query.embed) === `eventType:${id}` && embed && <EmbedSheet target={embed} closeHref={`${basePath}${sectionQuery}`} />}>
        <PageHeader
          className="-mb-4"
          icon="event-types"
          title={t("list.title")}
          titleHref="/event-types"
          crumbs={[{ label: et.title }]}
          status={<UnsavedStatus />}
          actions={
            <>
              <SaveButton isNew={false} />
              <EditorMenu
                title={et.title}
                previewUrl={user.username ? `/${user.username}/${et.slug}` : null}
                copyUrl={user.username ? `${profileUrl}/${et.slug}` : null}
                embedTarget={embed ? `eventType:${id}` : null}
                duplicate={duplicateEventTypeAction.bind(null, id)}
                remove={deleteEventTypeAction.bind(null, id)}
              />
            </>
          }
        />
        <SectionLayout
          nav={<SectionNav sections={sections} current={section} basePath={basePath} counts={{ workflows: workflows.length, links: links.length }} />}
        >
          <h2 className="sr-only">{et.title}</h2>
          {parent && (
            <Banner tone="info" title={t("editor.managedTitle", { team: parent.teamName })}>
              {parent.lockedFields.length
                ? t("editor.managedFields", { fields: parent.lockedFields.map((f) => LOCKABLE_LABELS[f as LockableField] ?? f).join(", ") })
                : t("editor.managedUrl")}
            </Banner>
          )}
          <EventTypeFormView
            meetingServerName={getEnv().meetingServer?.name ?? null}
            initial={eventTypeToForm(et)}
            schedules={schedules}
            profileUrl={profileUrl}
            isNew={false}
            {...calendars}
            calendarSettings={calendarSettings}
            action={saveEventTypeAction.bind(null, id)}
            paymentsAvailable={payments}
            section={section}
          />
          {section === "workflows" && (
            <WorkflowsPanel
              scope={{ kind: "event_type", id }}
              workflows={workflows.map(
                ({ id: wid, name, trigger, offsetMinutes, recipient, address, subject, body, enabled, isDefault }) => ({
                  id: wid,
                  name,
                  trigger,
                  offsetMinutes,
                  recipient,
                  address,
                  subject,
                  body,
                  enabled,
                  isDefault,
                }),
              )}
            />
          )}
          {section === "links" && (
            <PrivateLinksPanel
              eventTypeId={id}
              linkOnly={et.linkOnly}
              links={links.map((l) => ({
                id: l.id,
                url: `${profileUrl}/${et.slug}?link=${encodeURIComponent(l.token)}`,
                status: l.usedAt ? "used" : l.expiresAt && l.expiresAt.getTime() < now ? "expired" : "active",
                expires: l.expiresAt ? l.expiresAt.toISOString().slice(0, 10) : null,
              }))}
            />
          )}
        </SectionLayout>
      </ShellView>
    </EditorProvider>
  );
}
