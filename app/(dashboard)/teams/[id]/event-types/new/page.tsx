import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { PageFrame } from "@/components/shell/page-frame";
import { getDb } from "@/db/client";
import { EditorSections } from "@/features/event-types/editor/editor-sections";
import { EditorFooter, EditorStateProvider } from "@/features/event-types/editor/state";
import { DEFAULT_EVENT_TYPE } from "@/features/event-types/schemas";
import { teamEditorPlace } from "@/features/schedules/components/team-schedules-tab";
import { SCHEDULING_TYPES, type SchedulingType } from "@/features/teams/schemas";
import { createTeamEventTypeAction } from "@/features/teams/server/actions";
import { sessionActor } from "@/features/teams/server/actor";
import { orNotFound } from "@/features/teams/server/load";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { loadTeamPage } from "../../load";
import { organizationAppUrl } from "@/lib/tenant/origin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.meta");
  return { title: t("newEventType") };
}

/** A new team event type of one kind (`?type=`): its Basics, then Save opens it in the editor on its hosts. */
export default async function NewTeamEventTypePage({ params, searchParams }: PageProps<"/teams/[id]/event-types/new">) {
  const { id } = await params;
  const { type } = await searchParams;
  const t = await getTranslations("teams");
  const user = await requireUser();
  // An admin or one of the team's managers; anyone else gets the 404 page.
  const { team } = await orNotFound(loadTeamPage(getDb(), sessionActor(user), id));
  const kind = SCHEDULING_TYPES.find((s) => s === type) as SchedulingType | undefined;
  if (!kind) notFound();
  const place = teamEditorPlace(team, "event-types");
  const env = getEnv();
  return (
    <EditorStateProvider
      initial={env.meetingServer ? { ...DEFAULT_EVENT_TYPE, locations: [{ kind: "meeting_server", value: null }] } : DEFAULT_EVENT_TYPE}
      calendarSettings={{ conflictCalendarIds: [], destinationCalendarId: null }}
      action={createTeamEventTypeAction.bind(null, id, kind)}
      config={{
        team: true,
        isNew: true,
        profileUrl: `${await organizationAppUrl()}/team/${team.slug}`,
        hostName: team.name,
        schedules: [],
        calendars: [],
        connections: [],
        meetingServerName: env.meetingServer?.name ?? null,
        paymentsAvailable: false,
        weekStart: 1,
        bookingTarget: null,
        captcha: false,
      }}
    >
      <PageFrame
        kind="form"
        header={<PageHeader crumbs={[...place.crumbs, { label: t("meta.newEventType") }]} />}
        footer={<EditorFooter cancelHref={place.listHref} />}
      >
        <p className="text-sm text-muted-foreground">{t("newType.hostsLater", { description: t(`scheduling.${kind}`) })}</p>
        <EditorSections base={null} sections={["basics"]} />
      </PageFrame>
    </EditorStateProvider>
  );
}
