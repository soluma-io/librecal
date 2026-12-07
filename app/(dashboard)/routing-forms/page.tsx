import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { FormsTable } from "@/features/routing-forms/components/forms-table";
import { loadRoutingOverview } from "@/features/routing-forms/server/overview";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.index");
  return { title: t("title") };
}

export default async function RoutingFormsPage() {
  const t = await getTranslations("routingForms.index");
  const user = await requireUser();
  const { forms, titles, trend } = await loadRoutingOverview(getDb(), sessionActor(user), requestTime());
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="routing-forms"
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
        <FormsTable forms={forms} titles={titles} trend={trend} appUrl={appUrl} />
      )}
    </div>
  );
}
