"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth/client";
import { TwoFactorSettings } from "./two-factor-settings";

/** The required setup, on the sign-in frame: the same steps as Settings, then on to `next`. */
export function TwoFactorSetupCard({ email, hasPassword, next }: { email: string; hasPassword: boolean; next: string }) {
  const t = useTranslations("twoFactor.setup");
  const router = useRouter();
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 data-type-exception className="text-xl font-semibold">{t("title")}</h1>
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <TwoFactorSettings
          enabled={false}
          hasPassword={hasPassword}
          email={email}
          required
          onEnabled={() => {
            router.replace(next);
            router.refresh();
          }}
        />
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
