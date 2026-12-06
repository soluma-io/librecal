"use client";

import { useTranslations } from "next-intl";
import { useOptimistic, useState, useTransition } from "react";
import { DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { useServerText } from "@/lib/i18n/server-text-client";
import { setRoutingFormAcceptingAction } from "../server/actions";

/** The list's "Accepting" switch: opens or closes a form for new responses right away. */
export function AcceptingSwitch({ formId, name, accepting }: { formId: string; name: string; accepting: boolean }) {
  const t = useTranslations("routingForms.table");
  const serverText = useServerText();
  const [optimistic, setOptimistic] = useOptimistic(accepting);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (next: boolean) => {
    setError(null);
    startTransition(async () => {
      setOptimistic(next);
      const state = await setRoutingFormAcceptingAction(formId, next);
      if (state.status === "error") setError(serverText(state.message) ?? t("didntWork"));
    });
  };

  return (
    <div className="flex flex-col gap-1">
      {/* 44px touch target around the 36×20 switch. */}
      <label className="-m-3 flex min-h-11 w-fit cursor-pointer items-center p-3">
        <Switch checked={optimistic} disabled={pending} onCheckedChange={toggle} aria-label={t("switchLabel", { name })} />
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The top bar ⋮'s "Accepting responses": a checkbox item that opens or closes the form at once.
 * Selecting closes the menu and unmounts this item, so a failure goes to `onError` (state kept by the caller).
 */
export function AcceptingMenuItem({ formId, accepting, onError }: { formId: string; accepting: boolean; onError: (message: string | null) => void }) {
  const t = useTranslations("routingForms");
  const serverText = useServerText();
  const [optimistic, setOptimistic] = useOptimistic(accepting);
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenuCheckboxItem
      checked={optimistic}
      disabled={pending}
      onCheckedChange={(next) => {
        onError(null);
        startTransition(async () => {
          setOptimistic(next);
          const state = await setRoutingFormAcceptingAction(formId, next);
          if (state.status === "error") onError(serverText(state.message) ?? t("table.didntWork"));
        });
      }}
    >
      {t("menu.acceptingResponses")}
    </DropdownMenuCheckboxItem>
  );
}
