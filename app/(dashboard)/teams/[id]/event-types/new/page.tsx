import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { SectionLayout } from "@/components/section-layout";
import { editorSections } from "@/features/event-types/components/editor-sections";
import {
  EditorProvider,
  EventTypeFormView,
  SaveButton,
  SectionNav,
  UnsavedStatus,
} from "@/features/event-types/components/event-type-form";
import { DEFAULT_EVENT_TYPE } from "@/features/event-types/schemas";
import { atLeast } from "@/features/teams/roles";
import { SCHEDULING_LABELS, SCHEDULING_TYPES, type SchedulingType } from "@/features/teams/schemas";
import { createTeamEventTypeAction } from "@/features/teams/server/actions";
import { orNotFound } from "@/features/teams/server/load";
import { getTeam } from "@/features/teams/server/service";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "New team event type" };

export default async function NewTeamEventTypePage({ params, searchParams }: PageProps<"/teams/[id]/event-types/new">) {
  const { id } = await params;
  const { type } = await searchParams;
  const user = await requireUser();
  const team = await orNotFound(getTeam(getDb(), user.id, id));
  const kind = SCHEDULING_TYPES.find((t) => t === type) as SchedulingType | undefined;
  if (!kind || !atLeast(team.role, "admin")) notFound();
  const sections = editorSections({ team: true, isNew: true });
  return (
    <EditorProvider>
      <ShellView>
        <PageHeader
          className="-mb-4"
          icon="teams"
          title="Teams"
          crumbs={[{ label: team.name, href: `/teams/${id}` }, { label: "New team event type" }]}
          status={<UnsavedStatus />}
          actions={<SaveButton isNew />}
        />
        <SectionLayout nav={<SectionNav sections={sections} current={null} basePath={`/teams/${id}/event-types/new`} counts={{}} />}>
          <p className="text-sm text-muted-foreground">{SCHEDULING_LABELS[kind]}. You choose the hosts after saving.</p>
          <EventTypeFormView
            meetingServerName={getEnv().meetingServer?.name ?? null}
            initial={getEnv().meetingServer ? { ...DEFAULT_EVENT_TYPE, locations: [{ kind: "meeting_server", value: null }] } : DEFAULT_EVENT_TYPE}
            schedules={[]}
            profileUrl={`${getEnv().APP_URL}/team/${team.slug}`}
            isNew
            calendars={[]}
            connectedProviders={[]}
            calendarSettings={{ conflictCalendarIds: [], destinationCalendarId: null }}
            action={createTeamEventTypeAction.bind(null, id, kind)}
            team
            section={null}
          />
        </SectionLayout>
      </ShellView>
    </EditorProvider>
  );
}
