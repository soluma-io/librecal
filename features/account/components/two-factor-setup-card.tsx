"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth/client";
import { TwoFactorSettings } from "./two-factor-settings";

type TwoFactorSetupCardProps = { enabled: boolean; email: string; hasPassword: boolean; next: string };

/**
 * The required setup, on the sign-in frame: the same steps as Settings, then on to `next` once the
 * backup codes are saved. Whether two-factor was already on is read once, when the card mounts:
 * the page re-renders with `enabled` true as soon as the code is confirmed, and that must not
 * replace the backup codes still on screen.
 */
export function TwoFactorSetupCard({ enabled, email, hasPassword, next }: TwoFactorSetupCardProps) {
  const t = useTranslations("twoFactor.setup");
  const router = useRouter();
  const [alreadyOn] = useState(enabled);
  const goOn = () => {
    router.replace(next);
    router.refresh();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 data-type-exception className="text-xl font-semibold">{t("title")}</h1>
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {alreadyOn ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t("done")}</p>
            <Button type="button" className="self-start" onClick={goOn}>
              {t("continue")}
            </Button>
          </div>
        ) : (
          <TwoFactorSettings enabled={false} hasPassword={hasPassword} email={email} required onEnabled={goOn} />
        )}
        <Button
          type="button"
          variant="link"
          className="self-center text-muted-foreground"
          onClick={async () => {
            await authClient.signOut();
            router.push("/login");
            router.refresh();
          }}
        >
          <LogOut aria-hidden />
          {t("signOut")}
        </Button>
      </CardContent>
    </Card>
  );
}
