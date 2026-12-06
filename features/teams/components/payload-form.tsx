"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useActionState, useRef } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";

type Props = {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  payload: unknown;
  submitLabel: string;
  children?: (errors: Partial<Record<string, string>>) => ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  className?: string;
  /** Extra classes for the submit button itself (e.g. an outline button in the destructive colour). */
  buttonClassName?: string;
  /** Screen-reader name when the visible label is ambiguous (e.g. many "Remove" buttons). */
  submitAriaLabel?: string;
  /** Ask first (destructive actions): the submit button opens this dialog, which submits on confirm. */
  confirm?: { title: string; description: string; action: string };
  /** Names the form so a button elsewhere (a sheet's footer, the top bar) submits it with `form=`; then it draws no button of its own. */
  formId?: string;
  /** Drawn before the label (an outline button with its icon, rule 9). */
  icon?: ReactNode;
};

/** A form that posts its state as the JSON `payload` field (see `parsePayload`), with feedback. */
export function PayloadForm({
  action,
  payload,
  submitLabel,
  children,
  variant = "default",
  className,
  buttonClassName,
  submitAriaLabel,
  confirm,
  formId,
  icon,
}: Props) {
  const t = useTranslations("teams.payload");
  const st = useServerText();
  const [state, formAction, pending] = useActionState(action, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = Object.fromEntries(Object.entries(state.fieldErrors ?? {}).map(([key, message]) => [key, st(message)]));
  return (
    <form
      id={formId}
      ref={formRef}
      action={formAction}
      onSubmit={submitWithoutReset(formAction)}
      className={className ?? "flex flex-col gap-3"}
    >
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />
      {children?.(errors)}
      <div className="flex flex-wrap items-center gap-3">
        {formId ? null : confirm ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant={variant} className={buttonClassName} disabled={pending} aria-label={submitAriaLabel}>
                {pending ? <Spinner /> : icon}
                {pending ? t("saving") : submitLabel}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
                <AlertDialogDescription>{confirm.description}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => formRef.current?.requestSubmit()}>
                  {confirm.action}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <Button type="submit" variant={variant} className={buttonClassName} disabled={pending} aria-label={submitAriaLabel}>
            {pending ? <Spinner /> : icon}
            {pending ? t("saving") : submitLabel}
          </Button>
        )}
        {state.message && (
          <Alert variant={state.status === "error" ? "destructive" : "success"} className="w-auto">
            <AlertDescription>{st(state.message)}</AlertDescription>
          </Alert>
        )}
      </div>
    </form>
  );
}
