"use client";

import { Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DatePicker } from "@/components/ui/date-picker";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { createPrivateLinkAction } from "../server/extras-actions";

const FORM_ID = "link-form";

/** A new single-use link: its one optional field in the body, "Create" in the footer. */
export function PrivateLinkSheet({ eventTypeId, closeHref }: { eventTypeId: string; closeHref: string }) {
  const router = useRouter();
  const t = useTranslations("eventTypes.privateLinks");
  const st = useServerText();
  const [state, action] = useActionState<ActionState, FormData>(async (prev, data) => {
    const result = await createPrivateLinkAction(eventTypeId, prev, data);
    if (result.status === "success") router.replace(closeHref, { scroll: false });
    return result;
  }, idle);

  return (
    <ShellSheet icon={Link2} title={t("sheetTitle")} closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>{t("create")}</SheetAction> }}>
      <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-3">
        <FormField label={t("expiresLabel")} htmlFor="link-expires" hint={t("expiresHint")}>
          <DatePicker id="link-expires" name="expiresAt" clearable />
        </FormField>
        {state.status === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{st(state.message)}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
