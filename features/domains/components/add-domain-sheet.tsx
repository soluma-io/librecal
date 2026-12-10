"use client";

import { Globe } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { addDomainAction, type DomainActionState } from "../server/actions";

const FORM_ID = "add-domain-form";
/** An example of the format, the same in every language. */
const EXAMPLE = "book.example.com";

/**
 * The Add panel of the Domains section (ADR-0023, Stage 7): one host. Saving opens the new
 * domain's sheet (`recordsHref(host)`, built from `recordsHrefPrefix`), which shows the DNS records to create.
 */
export function AddDomainSheet({ closeHref, recordsHrefPrefix }: { closeHref: string; recordsHrefPrefix: string }) {
  const t = useTranslations("domains.addSheet");
  const st = useServerText();
  const router = useRouter();
  const [state, action] = useActionState<DomainActionState, FormData>(addDomainAction, idle);
  const [host, setHost] = useState("");
  const error = state.fieldErrors?.host ? st(state.fieldErrors.host) : undefined;

  useEffect(() => {
    if (state.status === "success" && state.host) router.replace(`${recordsHrefPrefix}${encodeURIComponent(state.host)}`, { scroll: false });
  }, [state, recordsHrefPrefix, router]);

  return (
    <ShellSheet icon={Globe} title={t("title")} closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>{t("save")}</SheetAction> }}>
      <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
        <input type="hidden" name="payload" value={JSON.stringify({ host })} />
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <ConfigField name="domain-host" label={t("host")} hint={t("hint")} error={error}>
          <Input
            id="domain-host"
            value={host}
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="url"
            placeholder={EXAMPLE}
            className={`${CONFIG_FIELD_CLASS} font-mono text-xs`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "domain-host-error" : "domain-host-hint"}
            onChange={(e) => setHost(e.target.value)}
          />
        </ConfigField>
        {state.status === "error" && state.message && !error && (
          <Alert variant="destructive">
            <AlertDescription>{st(state.message)}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
