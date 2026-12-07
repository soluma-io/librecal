"use client";

import { ShieldBan } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import type { BlocklistKind } from "../matcher";
import { MAX_REASON_LENGTH } from "../schemas";
import { addBlocklistAction } from "../server/actions";

const FORM_ID = "add-blocklist-form";
const KINDS: BlocklistKind[] = ["domain", "email"];

/**
 * The Add panel of the blocklist (ADM-015): a kind, one or more values (a paste of several lines
 * works) and an optional reason only admins see. Save in the footer (Mod+Enter); saving closes it.
 */
export function AddBlocklistSheet({ closeHref }: { closeHref: string }) {
  const t = useTranslations("blocklist.sheet");
  const st = useServerText();
  const router = useRouter();
  const [state, action] = useActionState<ActionState, FormData>(addBlocklistAction, idle);
  const [values, setValues] = useState<{ kind: BlocklistKind; values: string; reason: string }>({ kind: "domain", values: "", reason: "" });
  const errors = state.fieldErrors ?? {};
  const error = (key: string) => (errors[key] ? st(errors[key]) : undefined);

  useEffect(() => {
    if (state.status === "success") router.replace(closeHref, { scroll: false });
  }, [state, closeHref, router]);

  return (
    <ShellSheet icon={ShieldBan} title={t("title")} closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>{t("save")}</SheetAction> }}>
      <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
        <input type="hidden" name="payload" value={JSON.stringify(values)} />
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs text-muted-foreground">{t("kind")}</legend>
          <RadioGroup value={values.kind} onValueChange={(kind) => setValues((v) => ({ ...v, kind: kind as BlocklistKind }))}>
            {KINDS.map((kind) => (
              <Field key={kind} orientation="horizontal">
                <RadioGroupItem id={`blocklist-kind-${kind}`} value={kind} />
                <FieldLabel htmlFor={`blocklist-kind-${kind}`} className="font-normal">
                  {kind === "domain" ? t("kindDomain") : t("kindEmail")}
                </FieldLabel>
              </Field>
            ))}
          </RadioGroup>
        </fieldset>
        <ConfigField
          name="blocklist-values"
          label={values.kind === "domain" ? t("domains") : t("emails")}
          hint={values.kind === "domain" ? t("domainsHint") : t("emailsHint")}
          error={error("values")}
        >
          <Textarea
            id="blocklist-values"
            value={values.values}
            required
            rows={6}
            autoFocus
            spellCheck={false}
            placeholder={values.kind === "domain" ? t("domainsPlaceholder") : t("emailsPlaceholder")}
            className="font-mono text-xs"
            aria-invalid={errors.values ? true : undefined}
            aria-describedby={errors.values ? "blocklist-values-error" : "blocklist-values-hint"}
            onChange={(e) => setValues((v) => ({ ...v, values: e.target.value }))}
          />
        </ConfigField>
        <ConfigField name="blocklist-reason" label={t("reason")} hint={t("reasonHint")} error={error("reason")}>
          <Input
            id="blocklist-reason"
            value={values.reason}
            maxLength={MAX_REASON_LENGTH}
            className={CONFIG_FIELD_CLASS}
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={errors.reason ? "blocklist-reason-error" : "blocklist-reason-hint"}
            onChange={(e) => setValues((v) => ({ ...v, reason: e.target.value }))}
          />
        </ConfigField>
        {state.status === "error" && state.message && !errors.values && (
          <Alert variant="destructive">
            <AlertDescription>{st(state.message)}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
