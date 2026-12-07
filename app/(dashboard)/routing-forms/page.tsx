import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { FormsTable, formsOf } from "@/features/routing-forms/components/forms-table";
import { loadRoutingOverview } from "@/features/routing-forms/server/overview";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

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
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="event-types"
        title={t("title")}
        actions={
          <Button asChild size="bar">
            <Link href="/routing-forms/new">
              <Plus aria-hidden />
              <BarLabel>{t("new")}</BarLabel>
            </Link>
          </Button>
        }
      />
      {forms.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <FormsTable forms={forms} titles={titles} trend={trend} appUrl={appUrl} label={table("label")} />
      )}
    </div>
  );
}
