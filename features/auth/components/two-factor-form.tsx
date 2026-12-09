"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { withLangParam } from "@/lib/i18n/links";

/** Better Auth's two-factor error codes, in the page's language. */
const ERROR_KEYS = {
  INVALID_CODE: "errors.invalidCode",
  INVALID_BACKUP_CODE: "errors.invalidBackupCode",
  INVALID_TWO_FACTOR_COOKIE: "errors.expired",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "errors.expired",
  ACCOUNT_TEMPORARILY_LOCKED: "errors.locked",
} as const;

type VerifyError = { status?: number; code?: string } | null;

/**
 * The second step of signing in (after a password or an email link): a code from the
 * authenticator app, or a backup code. The challenge lives in the two-factor plugin's cookie.
 */
export function TwoFactorChallengeForm({ next }: { next: string }) {
  const t = useTranslations("twoFactor.challenge");
  const router = useRouter();
  const lang = useSearchParams().get("lang");
  const [mode, setMode] = useState<"app" | "backup">("app");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const message = (e: VerifyError) => {
    if (e?.code && Object.hasOwn(ERROR_KEYS, e.code)) return t(ERROR_KEYS[e.code as keyof typeof ERROR_KEYS]);
    if (e?.status === 429) return t("errors.tooManyRequests");
    return t("errors.generic");
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    setPending(true);
    setError(null);
    try {
      const { error: failed } = mode === "app" ? await authClient.twoFactor.verifyTotp({ code }) : await authClient.twoFactor.verifyBackupCode({ code });
      if (failed) {
        setError(message(failed));
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError(t("errors.network"));
    } finally {
      setPending(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 data-type-exception className="text-xl font-semibold">{t("title")}</h1>
        </CardTitle>
        <CardDescription>{mode === "app" ? t("description") : t("backupDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <form key={mode} onSubmit={onSubmit} className="flex flex-col gap-4">
          <FormField tone="public" label={mode === "app" ? t("code") : t("backupCode")} htmlFor="code">
            {mode === "app" ? (
              <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus />
            ) : (
              <Input id="code" name="code" autoComplete="off" spellCheck={false} required autoFocus />
            )}
          </FormField>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            {pending && <Spinner />}
            {pending ? t("pending") : t("submit")}
          </Button>
        </form>
        <div className="flex flex-col items-center gap-1 text-center text-sm">
          <Button
            type="button"
            variant="link"
            className="text-muted-foreground"
            onClick={() => {
              setError(null);
              setMode(mode === "app" ? "backup" : "app");
            }}
          >
            {mode === "app" ? t("useBackup") : t("useApp")}
          </Button>
          <Button asChild variant="link" className="text-muted-foreground">
            <Link href={withLangParam("/login", lang)}>{t("startOver")}</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
