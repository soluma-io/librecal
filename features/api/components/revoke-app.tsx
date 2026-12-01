"use client";

import { useActionState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { revokeAppAction } from "../server/actions";

export function RevokeApp({ keyId, name }: { keyId: string; name: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(revokeAppAction, idle);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="keyId" value={keyId} />
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" variant="outline" className="h-11 md:h-9" disabled={pending} aria-label={`Disconnect ${name}`}>
        {pending && <Spinner />}
        Disconnect
      </Button>
    </form>
  );
}
