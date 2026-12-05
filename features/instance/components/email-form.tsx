"use client";

import { ColorSetting, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import type { ResolvedSettings } from "../defaults";
import { emailFooter } from "../email-branding";
import { saveEmailAction } from "../server/actions";
import { HEX_COLOR, readableForeground } from "../theme/contrast";
import { AdminConfigPage, useAdminSettings } from "./admin-form";

const DEFAULT_BUTTON = "#111827";

type Props = { settings: Pick<ResolvedSettings, "appName" | "emailFooterText" | "emailButtonColor"> };

export function EmailForm({ settings }: Props) {
  const form = useAdminSettings(
    {
      emailButtonColor: settings.emailButtonColor === DEFAULT_BUTTON ? "" : settings.emailButtonColor,
      emailFooterText: settings.emailFooterText ?? "",
    },
    saveEmailAction,
  );
  const color = form.values.emailButtonColor;
  const button = HEX_COLOR.test(color) ? color : DEFAULT_BUTTON;
  return (
    <AdminConfigPage title="Emails" form={form}>
      <ConfigSection id="email-button-heading" title="Button color" description="The buttons in every email. The logo is included when it is a PNG, JPEG or WebP (email apps don't show SVG).">
        <ColorSetting form={form} name="emailButtonColor" label="Button color" placeholder={DEFAULT_BUTTON} />
      </ConfigSection>
      <ConfigSection id="email-footer-heading" title="Footer text" description="Replaces the “Sent by …” line at the bottom of every email. Leave blank for the default.">
        <TextSetting
          form={form}
          name="emailFooterText"
          label="Footer text"
          maxLength={300}
          placeholder={emailFooter({ ...settings, emailFooterText: null }, "account")}
          multiline
        />
      </ConfigSection>
      <ConfigSection id="email-preview-heading" title="Preview" description="How a booking email's button looks.">
        <div className="flex flex-col items-start gap-3 rounded-md border border-border bg-[#f6f7f9] p-4 text-[#334155]" aria-labelledby="email-preview-heading" role="img">
          <span className="text-sm">Your meeting is booked.</span>
          <span className="rounded-md px-4 py-2 text-sm" style={{ backgroundColor: button, color: readableForeground(button) }}>
            Reschedule or cancel
          </span>
        </div>
      </ConfigSection>
    </AdminConfigPage>
  );
}
