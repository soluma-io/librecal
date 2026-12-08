"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfigActions } from "@/components/config-fields";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useServerText } from "@/lib/i18n/server-text-client";
import { markPaymentReviewedAction } from "../server/actions";

/**
 * "Mark as checked" on a payment Stripe charged at another amount than the price: the booking's
 * sheet (its host) and Settings > Payments (an administrator). The page refreshes without the mark.
 */
export function MarkCheckedButton({ paymentId }: { paymentId: string }) {
  const t = useTranslations("payments.review");
  const st = useServerText();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const mark = () =>
    startTransition(async () => {
      const state = await markPaymentReviewedAction(paymentId);
      setError(state.status === "error" ? st(state.message) : undefined);
      if (state.status === "success") router.refresh();
    });
  return (
    <ConfigActions error={error}>
      <Button type="button" variant="outline" className="h-8 font-normal max-medium:h-11 max-medium:w-full" disabled={pending} onClick={mark}>
        {pending ? <Spinner /> : <Check aria-hidden />}
        {t("markChecked")}
      </Button>
    </ConfigActions>
  );
}
