"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ColorSetting, ConfigForm, DANGER_BUTTON_CLASS, DangerZone, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { type ActionState, idle } from "@/lib/actions";
import { fromActionState } from "@/lib/autosave";
import { useAutosave } from "@/lib/use-autosave";
import { PayloadForm } from "./payload-form";

type TeamValues = { name: string; slug: string; logoUrl: string; brandColor: string };
type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

const HTTPS = /^https:\/\/\S+$/i;

/**
 * The team's Settings tab (rule 13): name, URL, logo and colour in one centred column, each saved as
 * it changes (the update action takes the whole team, so each save sends the saved values with the
 * changed field on top); Delete team is the Danger zone, for owners, behind a confirm.
 */
export function TeamSettings({ initial, update, remove, appUrl }: {
  initial: TeamValues;
  update: Action;
  /** The owner's delete action; absent for admins. */
  remove?: (prev: ActionState) => Promise<ActionState>;
  appUrl: string;
}) {
  const t = useTranslations("teams.settings");
  const form = useAutosave<TeamValues>(initial, async (values) => {
    const data = new FormData();
    data.set("payload", JSON.stringify(values));
    return fromActionState(await update(idle, data));
  });
  const logo = form.values.logoUrl.trim();
  return (
    <>
      <ConfigForm form={form}>
        <ConfigSection id="team-name-heading" title={t("nameTitle")} description={t("nameDescription")}>
          <TextSetting form={form} name="name" label={t("teamName")} maxLength={100} required />
        </ConfigSection>
        <ConfigSection id="team-url-heading" title={t("urlTitle")} description={t("urlDescription")}>
          <TextSetting form={form} name="slug" label={t("teamUrl")} prefix={`${appUrl.replace(/^https?:\/\//, "")}/team/`} maxLength={64} required spellCheck={false} />
        </ConfigSection>
        <ConfigSection id="team-logo-heading" title={t("logoTitle")} description={t("logoDescription")}>
          <div className="flex items-start gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40">
              {HTTPS.test(logo) ? (
                // eslint-disable-next-line @next/next/no-img-element -- an address the team gave, shown as it is
                <img src={logo} alt={t("currentLogo")} referrerPolicy="no-referrer" className="max-h-14 max-w-14 object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">{t("none")}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <TextSetting form={form} name="logoUrl" label={t("logoUrl")} hint={t("logoHint")} maxLength={2000} spellCheck={false} />
            </div>
          </div>
        </ConfigSection>
        <ConfigSection id="team-color-heading" title={t("colorTitle")} description={t("colorDescription")}>
          {/* eslint-disable-next-line no-restricted-syntax -- an example colour, not text: the same in every language */}
          <ColorSetting form={form} name="brandColor" label={t("brandColor")} placeholder="#2563eb" blank={t("colorBlank")} />
        </ConfigSection>
      </ConfigForm>
      {remove && (
        <DangerZone description={t("dangerDescription")}>
          <PayloadForm
            action={remove}
            payload={{}}
            submitLabel={t("delete")}
            variant="outline"
            buttonClassName={DANGER_BUTTON_CLASS}
            icon={<Trash2 aria-hidden />}
            confirm={{
              title: t("deleteTitle", { name: initial.name }),
              description: t("deleteBody"),
              action: t("delete"),
            }}
          />
        </DangerZone>
      )}
    </>
  );
}
