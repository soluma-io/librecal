"use client";

import { Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { CONFIG_FIELD_CLASS, ConfigField, SwitchList } from "@/components/config-fields";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { slugify } from "@/features/event-types/schemas";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { createTeamAction } from "../server/actions";

const FORM_ID = "new-team-form";

/**
 * Administration / Teams > New team (rules 2, 3, 10, 11): the sheet the top bar opens. Name, URL
 * (filled from the name until edited) and Private, off by default; "Create team" in the footer
 * (Mod+Enter). Creating opens the new team's page.
 */
export function NewTeamSheet({ appUrl, closeHref }: { appUrl: string; closeHref: string }) {
  const t = useTranslations("adminTeams.sheet");
  const st = useServerText();
  const [state, action] = useActionState<ActionState, FormData>(createTeamAction, idle);
  const [values, setValues] = useState({ name: "", slug: "", isPrivate: false });
  const [slugTouched, setSlugTouched] = useState(false);
  const errors = state.fieldErrors ?? {};
  const error = (key: string) => (errors[key] ? st(errors[key]) : undefined);
  const address = `${appUrl}/team/${values.slug || "…"}`;
  const described = (key: string) => (errors[key] ? `new-team-${key}-error` : undefined);

  return (
    <ShellSheet icon={Users} title={t("title")} closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>{t("create")}</SheetAction> }}>
      <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
        <input type="hidden" name="payload" value={JSON.stringify(values)} />
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <ConfigField name="new-team-name" label={t("name")} error={error("name")}>
          <Input
            id="new-team-name"
            value={values.name}
            required
            maxLength={100}
            autoFocus
            className={CONFIG_FIELD_CLASS}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={described("name")}
            onChange={(e) => {
              const name = e.target.value;
              setValues((v) => ({ ...v, name, ...(slugTouched ? {} : { slug: name.trim() ? slugify(name) : "" }) }));
            }}
          />
        </ConfigField>
        <ConfigField name="new-team-slug" label={t("url")} hint={address} error={error("slug")}>
          <Input
            id="new-team-slug"
            value={values.slug}
            required
            maxLength={64}
            className={CONFIG_FIELD_CLASS}
            aria-invalid={errors.slug ? true : undefined}
            aria-describedby={errors.slug ? described("slug") : "new-team-slug-hint"}
            onChange={(e) => {
              setSlugTouched(true);
              setValues((v) => ({ ...v, slug: e.target.value }));
            }}
          />
        </ConfigField>
        <SwitchList>
          <div className="flex min-h-14 items-center gap-3 px-3 py-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <label htmlFor="new-team-private" className="text-sm font-medium">{t("private")}</label>
              <span id="new-team-private-hint" className="text-xs text-muted-foreground">{t("privateDescription")}</span>
              {errors.isPrivate && <FieldError className="text-xs">{st(errors.isPrivate)}</FieldError>}
            </div>
            <Switch
              id="new-team-private"
              checked={values.isPrivate}
              onCheckedChange={(isPrivate) => setValues((v) => ({ ...v, isPrivate }))}
              aria-describedby="new-team-private-hint"
            />
          </div>
        </SwitchList>
        {state.status === "error" && state.message && (
          <Alert variant="destructive">
            <AlertDescription>{st(state.message)}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
