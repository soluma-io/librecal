import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headerFor, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { teamEventTypeTarget } from "@/features/embed/targets";
import { SectionLayout } from "@/components/section-layout";
import { editorSections, resolveSection } from "@/features/event-types/components/editor-sections";
import {
  EditorMenu,
  EditorProvider,
  EventTypeFormView,
  SaveButton,
  SectionNav,
  UnsavedStatus,
} from "@/features/event-types/components/event-type-form";
import { eventTypeToForm } from "@/features/event-types/form-input";
import { durationsOf } from "@/features/event-types/server/service";
import { HostsPanel } from "@/features/teams/components/hosts-panel";
import { ManagedPanel } from "@/features/teams/components/managed-panel";
import { LOCKABLE_FIELDS, type LockableField } from "@/features/teams/schemas";
import {
  deleteTeamEventTypeAction,
  saveHostsAction,
  saveManagedAction,
  saveTeamEventTypeAction,
} from "@/features/teams/server/actions";
import { getTeamEventType } from "@/features/teams/server/event-types";
import { orNotFound } from "@/features/teams/server/load";
import { listMembers } from "@/features/teams/server/service";
import { teamEditorPlace } from "@/features/schedules/components/team-schedules-tab";
import { loadTeamPage } from "../../load";
import { paymentsAvailable } from "@/features/payments/server/config";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.meta");
  return { title: t("editEventType") };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** A team event type: settings, then hosts (TEAM-004…007) or assignments and locks (TEAM-008). */
export default async function TeamEventTypePage({ params, searchParams }: PageProps<"/teams/[id]/event-types/[eventTypeId]">) {
  const { id, eventTypeId } = await params;
  const query = await searchParams;
  const t = await getTranslations("teams");
  const ts = await getTranslations("eventTypes.sections");
  const user = await requireUser();
  const db = getDb();
  const { team, viewer } = await orNotFound(loadTeamPage(db, sessionActor(user), id));
  const et = await orNotFound(getTeamEventType(db, sessionActor(user), id, eventTypeId));
  const place = await teamEditorPlace(viewer, team, "event-types");
  const [memberRows, payments] = await Promise.all([listMembers(db, sessionActor(user), id), paymentsAvailable(db, getEnv())]);
  const members = memberRows.map((m) => ({ userId: m.userId, name: m.name }));
  const appUrl = getEnv().APP_URL;
  const teamUrl = `${appUrl}/team/${team.slug}`;
  const managed = et.schedulingType === "managed";
  const embed = teamEventTypeTarget(team.slug, {
    slug: et.slug,
    title: et.title,
    durations: durationsOf(et),
    schedulingType: et.schedulingType,
  });

  // A team event type opens on its hosts (or assignments): that is what it needs first.
  const sections = editorSections({ team: true, isNew: false, managed }, (key) => ts(key));
  const landing = sections[1]!.key;
  const section = resolveSection(first(query.section), sections, landing);
  const basePath = `/teams/${id}/event-types/${eventTypeId}`;
  const embedValue = `teamEventType:${eventTypeId}`;

  return (
    <EditorProvider>
      <ShellView
        sheet={
          first(query.embed) === embedValue && embed && (
            <EmbedSheet target={embed} closeHref={section === landing ? basePath : `${basePath}?section=${section}`} />
          )
        }
      >
        <PageHeader
          className="-mb-4"
          {...headerFor(place, et.title)}
          status={<UnsavedStatus />}
          actions={
            <>
              <SaveButton isNew={false} />
              <EditorMenu
                title={et.title}
                previewUrl={managed ? null : `/team/${team.slug}/${et.slug}`}
                copyUrl={managed ? null : `${teamUrl}/${et.slug}`}
                embedTarget={embed ? embedValue : null}
                remove={deleteTeamEventTypeAction.bind(null, id, eventTypeId)}
              />
            </>
          }
        />
        <SectionLayout nav={<SectionNav sections={sections} current={section} basePath={basePath} counts={{}} />}>
          <h2 className="sr-only">{et.title}</h2>
          <p className="text-sm text-muted-foreground">{t(`scheduling.${et.schedulingType ?? "collective"}`)}</p>
          <EventTypeFormView
            meetingServerName={getEnv().meetingServer?.name ?? null}
            initial={eventTypeToForm(et)}
            schedules={[]}
            profileUrl={teamUrl}
            isNew={false}
            calendars={[]}
            connectedProviders={[]}
            calendarSettings={{ conflictCalendarIds: [], destinationCalendarId: null }}
            action={saveTeamEventTypeAction.bind(null, id, eventTypeId)}
            paymentsAvailable={payments}
            team
            section={section}
          />
          {section === "assignment" && (
            <ManagedPanel
              members={members}
              assignees={et.hosts.map((h) => h.userId)}
              lockedFields={et.lockedFields.filter((f): f is LockableField => f in LOCKABLE_FIELDS)}
              action={saveManagedAction.bind(null, id, eventTypeId)}
            />
          )}
          {section === "hosts" && (
            <HostsPanel
              members={members}
              initial={et.hosts.map((h) => ({
                userId: h.userId,
                isFixed: h.isFixed,
                weight: h.weight,
                priority: h.priority,
              }))}
              initialAssignAll={et.assignAllTeamMembers}
              windowDays={et.roundRobinWindowDays}
              roundRobin={et.schedulingType === "round_robin"}
              action={saveHostsAction.bind(null, id, eventTypeId)}
            />
          )}
        </SectionLayout>
      </ShellView>
    </EditorProvider>
  );
}
