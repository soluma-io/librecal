import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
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
import { createEventTypeAction } from "@/features/event-types/server/actions";
import { calendarName } from "@/features/calendars/components/display";
import { requestFeedName } from "@/features/calendars/server/feed-name";
import { listConnections } from "@/features/calendars/server/connections";
import { ensureDefaultSchedule, listSchedules } from "@/features/schedules/server/service";
import { paymentsAvailable } from "@/features/payments/server/config";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("eventTypes.editor");
  return { title: t("newTitle") };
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

export default async function NewEventTypePage() {
  const user = await requireUser();
  const t = await getTranslations("eventTypes");
  const db = getDb();
  await ensureDefaultSchedule(db, user.id, user.timeZone ?? "UTC");
  const [schedules, calendars, payments] = await Promise.all([listSchedules(db, user.id), calendarProps(user.id), paymentsAvailable(db, getEnv())]);
  const sections = editorSections({ team: false, isNew: true }, (key) => t(`sections.${key}`));
  return (
    <EditorProvider>
      <ShellView>
        <PageHeader
          className="-mb-4"
          icon="event-types"
          title={t("list.title")}
          titleHref="/event-types"
          crumbs={[{ label: t("editor.newTitle") }]}
          status={<UnsavedStatus />}
          actions={<SaveButton isNew />}
        />
        {/* A new event type shows every section in one scroll; the list jumps to them. */}
        <SectionLayout nav={<SectionNav sections={sections} current={null} basePath="/event-types/new" counts={{}} />}>
          <EventTypeFormView
            meetingServerName={getEnv().meetingServer?.name ?? null}
            initial={getEnv().meetingServer ? { ...DEFAULT_EVENT_TYPE, locations: [{ kind: "meeting_server", value: null }] } : DEFAULT_EVENT_TYPE}
            schedules={schedules}
            profileUrl={`${getEnv().APP_URL}/${user.username ?? "username"}`}
            isNew
            {...calendars}
            calendarSettings={{ conflictCalendarIds: [], destinationCalendarId: null }}
            action={createEventTypeAction}
            paymentsAvailable={payments}
            section={null}
          />
        </SectionLayout>
      </ShellView>
    </EditorProvider>
  );
}
