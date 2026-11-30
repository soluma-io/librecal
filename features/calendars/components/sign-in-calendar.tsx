"use client";

import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { cn } from "@/lib/cn";
import { turnOnCalendarFromSignInAction } from "../server/actions";
import { logoClass } from "./connect-section";

/** Back here after the provider; `connected=oidc_caldav` tells the page the sign-in went through. */
const AFTER_SIGN_IN = "/settings/calendars?connected=oidc_caldav";

/**
 * Calendars from the sign-in provider (INT-017) connect when the person signs in, so connecting
 * or reconnecting them means signing in again. `turnOn` first undoes an earlier removal.
 */
export function SignInAgainButton({ label, turnOn = false, className }: { label: string; turnOn?: boolean; className?: string }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const signIn = () =>
    startTransition(async () => {
      setFailed(false);
      try {
        if (turnOn) await turnOnCalendarFromSignInAction();
        // Provider errors come back as ?error= on this page.
        const { error } = await authClient.signIn.social({ provider: OIDC_PROVIDER_ID, callbackURL: AFTER_SIGN_IN, errorCallbackURL: "/settings/calendars" });
        if (error) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  return (
    <span className="flex flex-col items-end gap-1">
      <Button type="button" disabled={pending} onClick={signIn} className={cn("h-9 rounded-md px-3.5 text-[13px]", className)}>
        {pending && <Spinner />}
        {label}
      </Button>
      {failed && (
        <span role="alert" className="text-xs text-destructive">
          Couldn&apos;t start the sign-in. Try again.
        </span>
      )}
    </span>
  );
}

/**
 * Shown when the provider's calendars aren't connected: after the person removed them ("off"),
 * or when a sign-in didn't connect them ("not_connected", e.g. the server was unreachable).
 */
export function SignInCalendarCard({ name, offer }: { name: string; offer: "off" | "not_connected" }) {
  const title = `${name} calendar`;
  return (
    <section aria-labelledby="sign-in-calendar" className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[12px] border border-border bg-card p-4 md:px-5 md:py-[18px]">
      <span className={logoClass} aria-hidden>
        {name.slice(0, 2)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 id="sign-in-calendar" className="truncate text-base font-semibold">
          {title}
        </h2>
        <span className="text-[13px] text-muted-foreground">
          {offer === "off"
            ? `Turned off: signing in with ${name} doesn't connect it. Turn it on to sign in again and connect its calendars.`
            : `Not connected. Sign in with ${name} again to connect its calendars.`}
        </span>
      </div>
      <SignInAgainButton label={offer === "off" ? "Turn on" : "Sign in again"} turnOn={offer === "off"} />
    </section>
  );
}

/** After returning from the provider: the calendars connect right after the sign-in. */
export function SignInConnectingNotice({ name, connected }: { name: string; connected: boolean }) {
  return (
    <Alert variant="success">
      <AlertDescription>
        {connected ? `Your ${name} calendar is connected.` : `Signed in. Your ${name} calendar connects in a moment; reload this page if it doesn't appear.`}
      </AlertDescription>
    </Alert>
  );
}
