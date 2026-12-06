"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { decideBookingAction, decideBySignatureAction } from "../server/decision-actions";

type Signed = { uid: string; exp: string; sig: string };

/**
 * Accept/reject a pending booking (BKG-012), either from the dashboard (signed in) or from the
 * signed email link (`signed`, which is valid for its one action only). Rejecting takes an
 * optional reason for the invitee.
 */
export function DecisionForm({ bookingId, signed, initial = "accept" }: { bookingId?: string; signed?: Signed; initial?: "accept" | "reject" }) {
  const t = useTranslations("decision");
  const say = useServerText();
  const [decision, setDecision] = useState<"accept" | "reject">(initial);
  const [state, action, pending] = useActionState<ActionState, FormData>(signed ? decideBySignatureAction : decideBookingAction, idle);

  if (state.status === "success")
    return (
      <Alert variant="success">
        <AlertDescription>{say(state.message)}</AlertDescription>
      </Alert>
    );

  return (
    <form action={action} className="flex flex-col gap-3">
      {signed ? (
        <>
          <input type="hidden" name="uid" value={signed.uid} />
          <input type="hidden" name="exp" value={signed.exp} />
          <input type="hidden" name="sig" value={signed.sig} />
        </>
      ) : (
        <input type="hidden" name="bookingId" value={bookingId} />
      )}
      <input type="hidden" name="decision" value={decision} />
      {decision === "reject" && (
        <FormField label={t("reason")} htmlFor={`reason-${bookingId ?? signed?.uid}`}>
          <Input id={`reason-${bookingId ?? signed?.uid}`} name="reason" maxLength={500} />
        </FormField>
      )}
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{say(state.message)}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {decision === "accept" ? (
          <>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner />}
              {t("accept")}
            </Button>
            {!signed && (
              <Button type="button" variant="outline" onClick={() => setDecision("reject")}>
                {t("rejectMore")}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Spinner />}
              {t("rejectBooking")}
            </Button>
            {!signed && (
              <Button type="button" variant="ghost" onClick={() => setDecision("accept")}>
                {t("back")}
              </Button>
            )}
          </>
        )}
      </div>
    </form>
  );
}

/** The page the decision was made on, minus the open booking (it may leave the list), with a notice for the page to show. */
function noticeHref(notice: "accepted" | "rejected"): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("booking");
  url.searchParams.set("notice", notice);
  return `${url.pathname}${url.search}`;
}

/**
 * A decision action that, once it went through, leaves for the page's notice. The answer has to
 * outlive the row: the decided booking leaves the list and takes its sheet, and this form, with it.
 */
function useDecide(notice: "accepted" | "rejected") {
  const router = useRouter();
  return useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await decideBookingAction(prev, formData);
    if (result.status === "success") router.replace(noticeHref(notice), { scroll: false });
    return result;
  }, idle);
}

/** The sheet footer's action for a pending booking: Accept, run by Mod+Enter. */
export function AcceptAction({ bookingId }: { bookingId: string }) {
  const t = useTranslations("decision");
  const say = useServerText();
  const [state, action, pending] = useDecide("accepted");
  return (
    <form action={action}>
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="decision" value="accept" />
      <SheetAction>
        {pending && <Spinner />}
        {t("accept")}
      </SheetAction>
      {state.status === "error" && (
        <p role="alert" className="fixed right-3 bottom-14 w-[calc(var(--shell-sheet)-1.5rem)] max-w-[calc(100%-1.5rem)] rounded-lg bg-attention-soft px-3 py-2 text-xs text-attention">
          {say(state.message)}
        </p>
      )}
    </form>
  );
}

/** Declining from the footer's ⋮: a dialog with an optional reason for the invitee. */
export function DeclineDialog({ bookingId, name, open, onOpenChange }: { bookingId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("decision");
  const say = useServerText();
  const [state, action, pending] = useDecide("rejected");
  const inputId = `decline-reason-${bookingId}`;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("decline.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("decline.body", { name })}</AlertDialogDescription>
        </AlertDialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="bookingId" value={bookingId} />
          <input type="hidden" name="decision" value="reject" />
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>{t("reason")}</Label>
            <Input id={inputId} name="reason" maxLength={500} />
          </div>
          {state.status === "error" && (
            <Alert variant="destructive">
              <AlertDescription>{say(state.message)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("decline.back")}</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Spinner />}
              {t("decline.confirm")}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
