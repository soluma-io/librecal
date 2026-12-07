"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { redeliverAdminAction } from "./admin-actions";

/** A finally failed delivery's ⋮ item: puts it back in the queue. */
export function RetryDelivery({ deliveryId }: { deliveryId: string }) {
  const t = useTranslations("automation.webhooks.log");
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenuItem disabled={pending} onSelect={() => startTransition(() => redeliverAdminAction(deliveryId))}>
      {t("retry")}
    </DropdownMenuItem>
  );
}
