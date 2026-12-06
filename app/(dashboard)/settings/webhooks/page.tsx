import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { TopBarMenu } from "@/components/overflow-menu";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { ViewRow, ViewTabs } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { getDb } from "@/db/client";
import { getProfile } from "@/features/settings/server/service";
import { DeliveryLog, deliveryRows } from "@/features/webhooks/components/delivery-log";
import { WebhookList } from "@/features/webhooks/components/webhook-list";
import { scopeActions, type WebhookScopeView } from "@/features/webhooks/components/webhook-scope";
import { WebhookSheet } from "@/features/webhooks/components/webhook-sheet";
import { deliveredPercent } from "@/features/webhooks/overview";
import { personalWebhookOverview } from "@/features/webhooks/server/overview";
import { listOwnerEventTypes } from "@/features/webhooks/server/service";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { cn } from "@/lib/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("automation.webhooks");
  return { title: t("title") };
}

const PATH = "/settings/webhooks";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function WebhooksPage({ searchParams }: PageProps<"/settings/webhooks">) {
  const user = await requireUser();
  const env = getEnv();
  const db = getDb();
  const params = await searchParams;
  const [t, say, locale] = await Promise.all([getTranslations("automation.webhooks"), getTranslations("automation.webhooks.text"), getLocale()]);
  const now = requestTime();
  const [overview, eventTypes, profile] = await Promise.all([personalWebhookOverview(db, user.id, now), listOwnerEventTypes(db, user.id), getProfile(db, user.id)]);
  const prefs = { locale, timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
  const scope: WebhookScopeView = { kind: "user", eventTypes };

  const deliveries = one(params.tab) === "deliveries";
  const show = deliveries && one(params.show) === "failed" ? "failed" : "all";
  const webhookParam = one(params.webhook);
  const open = webhookParam === "new" ? "new" : overview.webhooks.find((h) => h.id === webhookParam);
  const closeHref = deliveries ? `${PATH}?tab=deliveries${show === "failed" ? "&show=failed" : ""}` : PATH;
  const percent = deliveredPercent(overview.week);
  const rows = deliveryRows(overview, now, prefs, show, say);

  return (
    <ShellView sheet={open && <WebhookSheet key={open === "new" ? "new" : open.id} hook={open === "new" ? null : open} scope={scope} closeHref={closeHref} />}>
      <PageHeader
        icon="webhooks"
        title={t("title")}
        actions={
          <>
            <Button size="bar" asChild>
              <Link href={`${PATH}?webhook=new`} scroll={false}>
                <Plus aria-hidden />
                <BarLabel>{t("newWebhook")}</BarLabel>
              </Link>
            </Button>
            <TopBarMenu>
              <DropdownMenuItem asChild>
                <a href={`${env.SOURCE_URL}/blob/main/docs/03-architecture/api-and-webhooks.md#webhooks`} target="_blank" rel="noreferrer">
                  {t("docs")}
                </a>
              </DropdownMenuItem>
            </TopBarMenu>
          </>
        }
      />
      <ViewRow
        end={
          deliveries && (
            <>
              {percent !== null && <span className="text-muted-foreground">{t("delivered", { percent })}</span>}
              <span className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-1.5">
                {t("show")}
                {(["all", "failed"] as const).map((value) => (
                  <Link
                    key={value}
                    href={value === "all" ? `${PATH}?tab=deliveries` : `${PATH}?tab=deliveries&show=failed`}
                    scroll={false}
                    aria-current={show === value ? "true" : undefined}
                    className={cn("rounded-sm px-1 hover:text-foreground", show === value && "bg-accent font-medium text-foreground")}
                  >
                    {value === "all" ? t("showAll") : t("showFailed")}
                  </Link>
                ))}
              </span>
            </>
          )
        }
      >
        <ViewTabs
          label={t("viewsLabel")}
          tabs={[
            { label: t("tabWebhooks"), href: PATH, count: overview.webhooks.length, current: !deliveries },
            { label: t("tabDeliveries"), href: `${PATH}?tab=deliveries`, count: overview.recent.length, current: deliveries },
          ]}
        />
      </ViewRow>
      {deliveries ? (
        <DeliveryLog rows={rows} redeliver={scopeActions(scope).redeliver} emptyText={show === "failed" ? t("emptyFailed") : t("emptyDeliveries")} />
      ) : (
        <WebhookList
          hooks={overview.webhooks}
          latestByWebhook={overview.latestByWebhook}
          now={now}
          scope={scope}
          hrefFor={(id) => `${PATH}?webhook=${id}`}
          currentId={open && open !== "new" ? open.id : undefined}
          emptyText={t("emptyPersonal")}
        />
      )}
    </ShellView>
  );
}
