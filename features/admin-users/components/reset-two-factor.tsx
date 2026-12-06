"use client";

import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ConfigActions } from "@/components/config-fields";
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
import { resetTwoFactorAction } from "@/features/account/server/two-factor-actions";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";

/**
 * A user's page, Security tab: the administrator's reset for a member who lost their authenticator
 * app and backup codes. Asks first; the page then shows two-factor as off.
 */
export function ResetTwoFactor({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations("twoFactor.admin");
  const st = useServerText();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const reset = () =>
    startTransition(async () => {
      const data = new FormData();
      data.set("userId", userId);
      const result = await resetTwoFactorAction(idle, data);
      setError(result.status === "error" ? st(result.message) : undefined);
    });
  return (
    <ConfigActions error={error}>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" className="h-7 font-normal max-medium:h-11 max-medium:w-full" disabled={pending}>
            {pending ? <Spinner /> : <RotateCcw aria-hidden />}
            {pending ? t("resetPending") : t("reset")}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("resetTitle", { name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("resetBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 rounded-md">{t("resetCancel")}</AlertDialogCancel>
            <AlertDialogAction className="h-8 rounded-md" onClick={reset}>
              {t("resetConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfigActions>
  );
}
