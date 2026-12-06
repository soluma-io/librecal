"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { answerConnectAction } from "../server/actions";

/** Allow or deny an app's request (API-013). After an answer the person goes back to the app. */
export function ConnectConsent({ token, appName }: { token: string; appName: string }) {
  const t = useTranslations("settings.connect.consent");
  const serverText = useServerText();
  const [state, action, pending] = useActionState<ActionState, FormData>(answerConnectAction, idle);

  if (state.status === "success")
    return (
      <div className="flex flex-col gap-3" data-testid="connect-done">
        <Alert variant="success">
          <AlertDescription>
            {state.message === "allowed" ? t("allowed", { app: appName }) : t("denied", { app: appName })}
          </AlertDescription>
        </Alert>
        <Button type="button" variant="outline" className="self-start" onClick={() => window.close()}>
          {t("close")}
        </Button>
      </div>
    );

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{serverText(state.message)}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="answer" value="allow" disabled={pending}>
          {pending && <Spinner />}
          {t("allow")}
        </Button>
        <Button type="submit" name="answer" value="deny" variant="outline" disabled={pending}>
          {t("deny")}
        </Button>
      </div>
    </form>
  );
}
