import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { FormsTable } from "@/features/routing-forms/components/forms-table";
import { loadRoutingOverview } from "@/features/routing-forms/server/overview";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Routing forms" };

export default async function RoutingFormsPage() {
  const user = await requireUser();
  const { forms, titles, trend } = await loadRoutingOverview(getDb(), user.id, requestTime());
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="routing-forms"
        title="Routing forms"
        actions={
          <Button asChild size="bar">
            <Link href="/routing-forms/new">
              <Plus aria-hidden />
              <BarLabel>New form</BarLabel>
            </Link>
          </Button>
        }
      />
      {forms.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No routing forms yet. Ask a few questions first, then send people to the right event type or a message.
        </p>
      ) : (
        <FormsTable forms={forms} titles={titles} trend={trend} appUrl={appUrl} />
      )}
    </div>
  );
}
