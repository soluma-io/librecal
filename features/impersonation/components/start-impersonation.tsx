"use client";

import { LogIn } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { type ActionState, idle } from "@/lib/actions";
import type { ImpersonationMode } from "@/lib/auth/impersonation-policy";
import { useServerText } from "@/lib/i18n/server-text-client";
import { startImpersonationAction } from "../server/actions";

export type StartImpersonationProps = {
  userId: string;
  name: string;
  /** The member's consent; the caller shows this only where `canOfferImpersonation` says yes. */
  consent: "read" | "write";
  /** The trigger's classes, so each page can fit it among its own actions. */
  className?: string;
  /** Controlled from a menu item: no button of its own, the caller opens the dialog. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * ADM-016: "Sign in as <name>" and its dialog: View only (the default) or, when the member allows
 * it, Allow changes, and a reason that the audit log keeps and the member sees. On success the
 * action opens the member's Home. Self-contained: any admin screen can place it.
 */
export function StartImpersonation({ userId, name, consent, className, open, onOpenChange }: StartImpersonationProps) {
  const t = useTranslations("impersonation.start");
  const st = useServerText();
  const [mode, setMode] = useState<ImpersonationMode>("read");
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(startImpersonationAction, idle);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open === undefined && (
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className={className}>
            <LogIn aria-hidden />
            {t("button", { name })}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title", { name })}</DialogTitle>
          <DialogDescription>{t("description", { name })}</DialogDescription>
        </DialogHeader>
        <form action={dispatch} className="flex flex-col gap-4">
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="mode" value={mode} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t("modeLabel")}</legend>
            <RadioGroup value={mode} onValueChange={(next) => setMode(next === "write" ? "write" : "read")}>
              <div className="flex items-center gap-2.5">
                <RadioGroupItem id="impersonation-read" value="read" />
                <Label htmlFor="impersonation-read" className="font-normal">{t("modeRead")}</Label>
              </div>
              {consent === "write" && (
                <div className="flex items-center gap-2.5">
                  <RadioGroupItem id="impersonation-write" value="write" />
                  <Label htmlFor="impersonation-write" className="font-normal">{t("modeWrite")}</Label>
                </div>
              )}
            </RadioGroup>
            <p className="text-sm text-muted-foreground">{consent === "write" ? t("modeHintWrite") : t("modeHintRead", { name })}</p>
          </fieldset>
          <FormField label={t("reasonLabel")} htmlFor="impersonation-reason" hint={t("reasonHint", { name })} error={st(state.fieldErrors?.reason)}>
            <Textarea id="impersonation-reason" name="reason" required maxLength={500} rows={3} />
          </FormField>
          {state.status === "error" && !state.fieldErrors && (
            <Alert variant="destructive">
              <AlertDescription>{st(state.message)}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" className="h-8 rounded-md">{t("cancel")}</Button>
            </DialogClose>
            <Button type="submit" disabled={pending} className="h-8 rounded-md">
              {pending && <Spinner />}
              {pending ? t("submitting") : t("button", { name })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
