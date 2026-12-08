"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useFormStatus } from "react-dom";
import { Banner } from "@/components/banner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { IMPERSONATION_PARAM } from "@/lib/auth/impersonation-policy";
import { stopImpersonationAction } from "../server/actions";

export type ImpersonationBannerProps = {
  memberName: string;
  adminName: string;
  write: boolean;
  /** The end time, already written out in the member's time zone and format. */
  endsAt: string;
};

function StopButton() {
  const t = useTranslations("impersonation.banner");
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="outline" className="h-7 shrink-0" disabled={pending}>
      {pending && <Spinner />}
      {pending ? t("stopping") : t("stop")}
    </Button>
  );
}

/** Why a change just did nothing: a refused Server Action comes back with `?impersonation=…`. */
function Refusal({ memberName }: { memberName: string }) {
  const t = useTranslations("impersonation.banner");
  const refusal = useSearchParams().get(IMPERSONATION_PARAM);
  if (refusal !== "read-only" && refusal !== "account") return null;
  return (
    <strong role="alert" className="block font-medium text-foreground">
      {refusal === "account" ? t("refusedAccount", { name: memberName }) : t("refusedReadOnly", { name: memberName })}
    </strong>
  );
}

/**
 * ADM-016: the notice at the top of the dashboard while an admin is signed in as a member: who,
 * View only or Changes allowed, until when, and Stop (back to the admin's own session).
 */
export function ImpersonationBanner({ memberName, adminName, write, endsAt }: ImpersonationBannerProps) {
  const t = useTranslations("impersonation.banner");
  return (
    <div data-impersonation-banner className="shrink-0 px-3 pt-3 medium:px-4">
      <Banner
        tone="warning"
        title={t("title", { name: memberName, mode: write ? "write" : "read", time: endsAt })}
        action={
          <form action={stopImpersonationAction}>
            <StopButton />
          </form>
        }
      >
        <Suspense fallback={null}>
          <Refusal memberName={memberName} />
        </Suspense>
        {t("detail", { admin: adminName })}
      </Banner>
    </div>
  );
}
