"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { redeliverAction } from "../server/actions";

/** A finally failed delivery's ⋮ item: puts it back in the queue. */
export function RetryDelivery({ deliveryId }: { deliveryId: string }) {
  const t = useTranslations("automation.webhooks.log");
  const [pending, startTransition] = useTransition();
  // A refusal (the delivery is no longer failed, or gone) leaves the log as it is; a reload shows why.
  const retry = () => startTransition(() => redeliverAction(deliveryId).catch(() => undefined));
  return (
    <DropdownMenuItem disabled={pending} onSelect={retry}>
      {t("retry")}
    </DropdownMenuItem>
  );
}
