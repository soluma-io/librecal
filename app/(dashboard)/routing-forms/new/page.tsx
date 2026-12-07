import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { ROUTING_FORM_ID, RoutingFormBuilder } from "@/features/routing-forms/components/routing-form-builder";
import { DEFAULT_ROUTING_FORM } from "@/features/routing-forms/schemas";
import { createRoutingFormAction } from "@/features/routing-forms/server/actions";
import { listEventTypeOptions, listManageableTeams } from "@/features/routing-forms/server/service";
import { requireUser } from "@/lib/auth/session";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.newPage");
  return { title: t("title") };
}

export default async function NewRoutingFormPage() {
  const [t, index] = await Promise.all([getTranslations("routingForms.newPage"), getTranslations("routingForms.index")]);
  const user = await requireUser();
  const db = getDb();
  const teams = await listManageableTeams(db, sessionActor(user));
  const owners = [{ key: "personal", label: t("ownerMe") }, ...teams.map((t) => ({ key: t.id, label: t.name }))];
  const lists = await Promise.all(
    owners.map((o) => listEventTypeOptions(db, { userId: user.id, teamId: o.key === "personal" ? null : o.key })),
  );
  const eventTypesByOwner = Object.fromEntries(owners.map((o, i) => [o.key, lists[i]]));

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="routing-forms"
        title={index("title")}
        crumbs={[{ label: t("crumb") }]}
        actions={
          <Button type="submit" form={ROUTING_FORM_ID} size="bar">
            <BarLabel>{t("create")}</BarLabel>
          </Button>
        }
      />
      <RoutingFormBuilder
        view="all"
        initial={DEFAULT_ROUTING_FORM}
        owners={owners}
        ownerKey="personal"
        eventTypesByOwner={eventTypesByOwner}
        action={createRoutingFormAction}
      />
    </div>
  );
}
