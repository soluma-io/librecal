"use client";

import { useActionState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { answerConnectAction } from "../server/actions";

/** Allow or deny an app's request (API-013). After an answer the person goes back to the app. */
export function ConnectConsent({ token, appName }: { token: string; appName: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(answerConnectAction, idle);

  if (state.status === "success")
    return (
      <div className="flex flex-col gap-3" data-testid="connect-done">
        <Alert variant="success">
          <AlertDescription>
            {state.message === "allowed"
              ? `${appName} is connected. You can close this tab and go back to it.`
              : `You denied ${appName}. Nothing was shared.`}
          </AlertDescription>
        </Alert>
        <Button type="button" variant="outline" className="self-start" onClick={() => window.close()}>
          Close this tab
        </Button>
      </div>
    );

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="answer" value="allow" disabled={pending}>
          {pending && <Spinner />}
          Allow
        </Button>
        <Button type="submit" name="answer" value="deny" variant="outline" disabled={pending}>
          Deny
        </Button>
      </div>
    </form>
  );
}
