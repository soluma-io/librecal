"use client";

import { Trash2 } from "lucide-react";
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
  const form = useAutosave<TeamValues>(initial, async (values) => {
    const data = new FormData();
    data.set("payload", JSON.stringify(values));
    return fromActionState(await update(idle, data));
  });
  const logo = form.values.logoUrl.trim();
  return (
    <>
      <ConfigForm form={form}>
        <ConfigSection id="team-name-heading" title="Name" description="How the team shows on its booking page and in emails.">
          <TextSetting form={form} name="name" label="Team name" maxLength={100} required />
        </ConfigSection>
        <ConfigSection id="team-url-heading" title="Team URL" description="The team's booking page. Links shared with the old address stop working when it changes.">
          <TextSetting form={form} name="slug" label="Team URL" prefix={`${appUrl.replace(/^https?:\/\//, "")}/team/`} maxLength={64} required spellCheck={false} />
        </ConfigSection>
        <ConfigSection id="team-logo-heading" title="Logo" description="Shown beside the team's name on its pages.">
          <div className="flex items-start gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40">
              {HTTPS.test(logo) ? (
                // eslint-disable-next-line @next/next/no-img-element -- an address the team gave, shown as it is
                <img src={logo} alt="Current team logo" referrerPolicy="no-referrer" className="max-h-14 max-w-14 object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">None</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <TextSetting form={form} name="logoUrl" label="Logo URL" hint="Optional, https:// only. A square picture works best." maxLength={2000} spellCheck={false} />
            </div>
          </div>
        </ConfigSection>
        <ConfigSection id="team-color-heading" title="Brand color" description="Buttons and highlights on the team's booking pages.">
          <ColorSetting form={form} name="brandColor" label="Brand color" placeholder="#2563eb" blank="None, e.g. #2563eb" />
        </ConfigSection>
      </ConfigForm>
      {remove && (
        <DangerZone description="Deletes the team, its event types and routing forms. Not possible while there are upcoming bookings.">
          <PayloadForm
            action={remove}
            payload={{}}
            submitLabel="Delete team"
            variant="outline"
            buttonClassName={DANGER_BUTTON_CLASS}
            icon={<Trash2 aria-hidden />}
            confirm={{
              title: `Delete ${initial.name}?`,
              description: "The team, its event types and routing forms are removed. This can't be undone.",
              action: "Delete team",
            }}
          />
        </DangerZone>
      )}
    </>
  );
}
