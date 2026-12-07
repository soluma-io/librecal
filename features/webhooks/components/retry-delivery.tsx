"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useState, useTransition } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useServerText } from "@/lib/i18n/server-text-client";
import { redeliverAction } from "../server/actions";

type Report = (error: string | undefined) => void;
const ReportContext = createContext<Report>(() => {});

/** The delivery log's frame: a Retry that is refused says why above the log (its menu has closed by then). */
export function RetryErrors({ children }: { children: ReactNode }) {
  const [error, setError] = useState<string>();
  return (
    <ReportContext.Provider value={setError}>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {children}
    </ReportContext.Provider>
  );
}

/** A finally failed delivery's ⋮ item: puts it back in the queue. */
export function RetryDelivery({ deliveryId }: { deliveryId: string }) {
  const t = useTranslations("automation.webhooks.log");
  const failed = useTranslations("integrations.webhook")("retryFailed");
  const serverText = useServerText();
  const report = useContext(ReportContext);
  const [pending, startTransition] = useTransition();
  const retry = () =>
    startTransition(async () => {
      report(undefined);
      try {
        const result = await redeliverAction(deliveryId);
        if (result.status === "error") report(serverText(result.message) ?? failed);
      } catch {
        report(failed);
      }
    });
  return (
    <DropdownMenuItem disabled={pending} onSelect={retry}>
      {t("retry")}
    </DropdownMenuItem>
  );
}
