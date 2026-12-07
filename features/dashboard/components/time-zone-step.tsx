"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { setTimeZoneAction } from "@/features/settings/server/actions";
import { useServerText } from "@/lib/i18n/server-text-client";

/** The browser's zone, or null when it reports none or UTC (then the user picks one in Settings). */
function detectTimeZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz !== "UTC" && tz !== "Etc/UTC" ? tz : null;
  } catch {
    return null;
  }
}

/**
 * Setup step: offers the browser's time zone as a one-click fix. The zone is only known after
 * hydration, so the first render matches the server's (no zone named yet).
 */
export function TimeZoneStep() {
  const t = useTranslations("shell.home");
  const serverText = useServerText();
  const [detected, setDetected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads a browser-only value once after mount
  useEffect(() => setDetected(detectTimeZone()), []);

  const label = detected?.replaceAll("_", " ");
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{t("setup.step.timeZone")}</span>
        <span className="text-xs text-muted-foreground">{label ? t("timeZone.hintDetected", { zone: label }) : t("timeZone.hint")}</span>
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
      </div>
      {detected ? (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          className="shrink-0"
          onClick={() =>
            startTransition(async () => {
              const result = await setTimeZoneAction(detected);
              setError(result.status === "error" ? serverText(result.message ?? t("timeZone.failed")) : null);
            })
          }
        >
          {pending && <Spinner />}
          {t("timeZone.use", { zone: label ?? "" })}
        </Button>
      ) : (
        <Button asChild variant="outline" className="shrink-0">
          <Link href="/settings/preferences">{t("timeZone.set")}</Link>
        </Button>
      )}
    </>
  );
}
