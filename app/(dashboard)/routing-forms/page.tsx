import { Route } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { PageFrame } from "@/components/shell/page-frame";
import { EmptyState } from "@/components/shell/empty-state";
import { PrimaryAction } from "@/components/shell/primary-action";
import { getDb } from "@/db/client";
import { FormsTable, formsOf } from "@/features/routing-forms/components/forms-table";
import { loadRoutingOverview } from "@/features/routing-forms/server/overview";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { sessionActor } from "@/features/teams/server/actor";
import { organizationAppUrl } from "@/lib/tenant/origin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.index");
  return { title: t("title") };
}

/**
 * Routing forms, under Event types in the panel: the person's own forms. A team's forms are on
 * its team page (Routing forms tab), for the people who run that team.
 */
export default async function RoutingFormsPage() {
  const [t, table] = await Promise.all([getTranslations("routingForms.index"), getTranslations("routingForms.table")]);
  const user = await requireUser();
  const { forms, titles, trend } = formsOf(await loadRoutingOverview(getDb(), sessionActor(user), requestTime()), null);
  const appUrl = await organizationAppUrl();

  return (
    <PageFrame kind="list" header={<PageHeader actions={<PrimaryAction href="/routing-forms/new" label={t("new")} />} />}>
      {forms.length === 0 ? (
        <EmptyState icon={Route} title={t("emptyTitle")}>
          {t("empty")}
        </EmptyState>
      ) : (
        <FormsTable forms={forms} titles={titles} trend={trend} appUrl={appUrl} label={table("label")} />
      )}
    </PageFrame>
  );
}
