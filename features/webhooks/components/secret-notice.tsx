"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Shows a freshly generated signing secret once, with a copy button. */
export function SecretNotice({ secret }: { secret: string }) {
  const t = useTranslations("automation.webhooks.secret");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-accent p-3">
      <p className="text-sm font-medium">{t("heading")}</p>
      <code className="break-all rounded bg-card px-2 py-1 text-xs" aria-label={t("label")}>
        {secret}
      </code>
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={copy}>
        {copied ? t("copied") : t("copy")}
      </Button>
    </div>
  );
}
