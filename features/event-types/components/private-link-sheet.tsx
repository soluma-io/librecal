"use client";

import { Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DatePicker } from "@/components/ui/date-picker";
import { type ActionState, idle } from "@/lib/actions";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { createPrivateLinkAction } from "../server/extras-actions";

const FORM_ID = "link-form";

/** A new single-use link: its one optional field in the body, "Create" in the footer. */
export function PrivateLinkSheet({ eventTypeId, closeHref }: { eventTypeId: string; closeHref: string }) {
  const router = useRouter();
  const [state, action] = useActionState<ActionState, FormData>(async (prev, data) => {
    const result = await createPrivateLinkAction(eventTypeId, prev, data);
    if (result.status === "success") router.replace(closeHref, { scroll: false });
    return result;
  }, idle);

  return (
    <ShellSheet icon={Link2} title="New single-use link" closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>Create</SheetAction> }}>
      <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-3">
        <FormField label="Expires on (optional)" htmlFor="link-expires" hint="Leave empty for a link that never expires. Each link books once.">
          <DatePicker id="link-expires" name="expiresAt" clearable />
        </FormField>
        {state.status === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
