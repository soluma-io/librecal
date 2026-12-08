import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { headerFor, PageHeader } from "@/components/page-header";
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
import { SCHEDULING_TYPES, type SchedulingType } from "@/features/teams/schemas";
import { createTeamEventTypeAction } from "@/features/teams/server/actions";
import { orNotFound } from "@/features/teams/server/load";
import { teamEditorPlace } from "@/features/schedules/components/team-schedules-tab";
import { loadTeamPage } from "../../load";
import { paymentsAvailable } from "@/features/payments/server/config";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.meta");
  return { title: t("newEventType") };
}

export default async function NewTeamEventTypePage({ params, searchParams }: PageProps<"/teams/[id]/event-types/new">) {
  const { id } = await params;
  const { type } = await searchParams;
  const t = await getTranslations("teams");
  const ts = await getTranslations("eventTypes.sections");
  const user = await requireUser();
  // An admin or one of the team's managers; anyone else gets the 404 page.
  const { team, viewer } = await orNotFound(loadTeamPage(getDb(), sessionActor(user), id));
  const kind = SCHEDULING_TYPES.find((t) => t === type) as SchedulingType | undefined;
  if (!kind) notFound();
  const place = await teamEditorPlace(viewer, team, "event-types");
  const sections = editorSections({ team: true, isNew: true }, (key) => ts(key));
  const payments = await paymentsAvailable(getDb(), getEnv());
  return (
    <EditorProvider>
      <ShellView>
        <PageHeader
          className="-mb-4"
          {...headerFor(place, t("meta.newEventType"))}
          status={<UnsavedStatus />}
          actions={<SaveButton isNew />}
        />
        <SectionLayout nav={<SectionNav sections={sections} current={null} basePath={`/teams/${id}/event-types/new`} counts={{}} />}>
          <p className="text-sm text-muted-foreground">{t("newType.hostsLater", { description: t(`scheduling.${kind}`) })}</p>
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
            paymentsAvailable={payments}
            team
            section={null}
          />
        </SectionLayout>
      </ShellView>
    </EditorProvider>
  );
}
