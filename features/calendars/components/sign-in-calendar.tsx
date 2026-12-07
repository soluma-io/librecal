"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { turnOnCalendarFromSignInAction } from "../server/actions";
import { logoClass } from "./connect-section";
import { CALENDARS_PATH } from "./display";

/** Back here after the provider; `connected=oidc_caldav` tells the page the sign-in went through. */
const AFTER_SIGN_IN = `${CALENDARS_PATH}?connected=oidc_caldav`;

/**
 * Calendars from the sign-in provider (INT-017) connect when the person signs in, so connecting
 * or reconnecting them means signing in again. `turnOn` first undoes an earlier removal.
 */
export function useSignInAgain(turnOn = false) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const run = () =>
    startTransition(async () => {
      setFailed(false);
      try {
        if (turnOn) await turnOnCalendarFromSignInAction();
        // Provider errors come back as ?error= on this page.
        const { error } = await authClient.signIn.social({ provider: OIDC_PROVIDER_ID, callbackURL: AFTER_SIGN_IN, errorCallbackURL: CALENDARS_PATH });
        if (error) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  return { pending, failed, run };
}

export function SignInAgainButton({ label, turnOn = false }: { label: string; turnOn?: boolean }) {
  const t = useTranslations("settings.signInCalendar");
  const { pending, failed, run } = useSignInAgain(turnOn);
  return (
    <span className="flex flex-col items-end gap-1">
      <Button type="button" variant="outline" size="bar" disabled={pending} onClick={run}>
        {pending && <Spinner />}
        {label}
      </Button>
      {failed && (
        <span role="alert" className="text-xs text-destructive">
          {t("failed")}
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
  const t = useTranslations("settings.signInCalendar");
  return (
    <section aria-labelledby="sign-in-calendar" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card p-3">
      <span className={logoClass} aria-hidden>
        {name.slice(0, 2)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <h2 id="sign-in-calendar" className="text-sm font-semibold break-words">
          {t("title", { name })}
        </h2>
        <span className="text-xs text-muted-foreground">
          {offer === "off" ? t("off", { name }) : t("notConnected", { name })}
        </span>
      </div>
      <SignInAgainButton label={offer === "off" ? t("turnOn") : t("signInAgain")} turnOn={offer === "off"} />
    </section>
  );
}

/** After returning from the provider: the calendars connect right after the sign-in. */
export function SignInConnectingNotice({ name, connected }: { name: string; connected: boolean }) {
  const t = useTranslations("settings.signInCalendar");
  return (
    <Alert variant="success">
      <AlertDescription>
        {connected ? t("connected", { name }) : t("connecting", { name })}
      </AlertDescription>
    </Alert>
  );
}
