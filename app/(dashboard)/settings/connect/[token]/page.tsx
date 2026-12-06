import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { getDb } from "@/db/client";
import { ConnectConsent } from "@/features/api/components/connect-consent";
import { scopeLabel } from "@/features/api/components/scopes";
import { findPendingConnect } from "@/features/api/server/connect";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.meta");
  return { title: t("connectApp"), referrer: "no-referrer" };
}

/**
 * The page an app sends someone to (API-013). Signed out, proxy.ts sends them through sign-in
 * first and back here. Nothing is shared until they press Allow.
 */
export default async function ConnectPage({ params }: PageProps<"/settings/connect/[token]">) {
  const t = await getTranslations("settings.connect.page");
  const ts = await getTranslations("settings.scopes");
  const user = await requireUser();
  const { token } = await params;
  const request = await findPendingConnect(getDb(), token, requestTime());

  if (!request)
    return (
      <div className={PAGE_CLASS}>
        <PageHeader title={t("expiredTitle")} />
        <div className="flex max-w-[46rem] flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <p className="text-sm">{t("expired")}</p>
          <p className="text-sm text-muted-foreground">
            {t.rich("yourApps", {
              link: (chunks) => (
                <Link className="underline underline-offset-4" href="/settings/apps">
                  {chunks}
                </Link>
              ),
            })}
          </p>
        </div>
      </div>
    );

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title={t("title", { app: request.appName })} description={t("description", { app: request.appName, email: user.email })} />
      <div className="flex max-w-[46rem] flex-col gap-4 rounded-lg border border-border bg-card p-3" data-testid="connect-request">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t("willBeAble")}</h2>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {request.scopes.map((scope) => (
              <li key={scope}>{scopeLabel(ts, scope)}</li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("warning", { app: request.appName })}
        </p>
        <ConnectConsent token={token} appName={request.appName} />
      </div>
    </div>
  );
}
