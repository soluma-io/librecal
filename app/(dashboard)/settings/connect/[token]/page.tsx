import type { Metadata } from "next";
import Link from "next/link";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { getDb } from "@/db/client";
import { ConnectConsent } from "@/features/api/components/connect-consent";
import { findPendingConnect } from "@/features/api/server/connect";
import { SCOPE_LABELS } from "@/lib/api/keys";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";

export const metadata: Metadata = { title: "Connect an app", referrer: "no-referrer" };

/**
 * The page an app sends someone to (API-013). Signed out, proxy.ts sends them through sign-in
 * first and back here. Nothing is shared until they press Allow.
 */
export default async function ConnectPage({ params }: PageProps<"/settings/connect/[token]">) {
  const user = await requireUser();
  const { token } = await params;
  const request = await findPendingConnect(getDb(), token, requestTime());

  if (!request)
    return (
      <div className={PAGE_CLASS}>
        <PageHeader title="Connect an app" />
        <div className="flex max-w-[46rem] flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <p className="text-sm">This link has expired or was used already. Start again from the app.</p>
          <p className="text-sm text-muted-foreground">
            Your connected apps are in <Link className="underline underline-offset-4" href="/settings/apps">Connected apps</Link>.
          </p>
        </div>
      </div>
    );

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title={`Connect ${request.appName}?`} description={`${request.appName} asks to use your account, ${user.email}.`} />
      <div className="flex max-w-[46rem] flex-col gap-4 rounded-lg border border-border bg-card p-3" data-testid="connect-request">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">It will be able to</h2>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {request.scopes.map((scope) => (
              <li key={scope}>{SCOPE_LABELS[scope]}</li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-muted-foreground">
          Only allow this if you just asked for it in {request.appName} yourself. You can disconnect it at any time in Settings, Connected apps. It can&apos;t
          change your password, settings or event types.
        </p>
        <ConnectConsent token={token} appName={request.appName} />
      </div>
    </div>
  );
}
