import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { PageFrame } from "@/components/shell/page-frame";
import { getDb } from "@/db/client";
import { listConnections } from "@/features/calendars/server/connections";
import { EditorSections } from "@/features/event-types/editor/editor-sections";
import { EditorFooter, EditorStateProvider } from "@/features/event-types/editor/state";
import { DEFAULT_EVENT_TYPE } from "@/features/event-types/schemas";
import { createEventTypeAction } from "@/features/event-types/server/actions";
import { ensureDefaultSchedule } from "@/features/schedules/server/service";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { organizationAppUrl } from "@/lib/tenant/origin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("eventTypes.editor");
  return { title: t("newTitle") };
}

/**
 * A new event type: its Basics, then Save opens it in the editor, where the rest of its settings
 * are. Everything else starts from the defaults.
 */
export default async function NewEventTypePage() {
  const user = await requireUser();
  const t = await getTranslations("eventTypes");
  const db = getDb();
  const env = getEnv();
  await ensureDefaultSchedule(db, user.id, user.timeZone ?? "UTC");
  const connections = await listConnections(db, user.id, env);
  return (
    <EditorStateProvider
      initial={env.meetingServer ? { ...DEFAULT_EVENT_TYPE, locations: [{ kind: "meeting_server", value: null }] } : DEFAULT_EVENT_TYPE}
      calendarSettings={{ conflictCalendarIds: [], destinationCalendarId: null }}
      action={createEventTypeAction}
      config={{
        team: false,
        isNew: true,
        profileUrl: `${await organizationAppUrl()}/${user.username ?? "username"}`,
        hostName: user.name,
        schedules: [],
        calendars: [],
        connections: connections.map((c) => ({ id: c.id, provider: c.provider, providerName: c.providerName, label: c.label, invalid: c.invalid })),
        meetingServerName: env.meetingServer?.name ?? null,
        paymentsAvailable: false,
        weekStart: 1,
        bookingTarget: null,
        captcha: false,
      }}
    >
      <PageFrame kind="form" header={<PageHeader crumbs={[{ label: t("editor.newTitle") }]} />} footer={<EditorFooter cancelHref="/event-types" />}>
        <p className="text-sm text-muted-foreground">{t("editor.newIntro")}</p>
        <EditorSections base={null} sections={["basics"]} />
      </PageFrame>
    </EditorStateProvider>
  );
}
