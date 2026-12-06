"use client";

import { useTranslations } from "next-intl";
import { ConfigForm, SwitchList, SwitchSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { useAdminSettings } from "@/features/instance/components/admin-form";
import { saveSecurityAction } from "@/features/instance/server/actions";

export type SecurityTabProps = {
  requireTwoFactor: boolean;
  /** Active accounts that have not set up two-factor. */
  withoutTwoFactor: number;
  /** OIDC_ONLY: the identity provider owns the second factor and the switch has no effect. */
  oidcOnly: boolean;
};

export function useSecuritySettings(requireTwoFactor: boolean) {
  return useAdminSettings({ requireTwoFactor }, saveSecurityAction);
}

/**
 * Users' Security tab (rules 13 and 15): whether every member must set up two-factor sign-in,
 * saved on change. Off by default; members without it are sent to setup at their next request.
 */
export function SecurityTab({ form, withoutTwoFactor, oidcOnly }: SecurityTabProps & { form: ReturnType<typeof useSecuritySettings> }) {
  const t = useTranslations("twoFactor.admin");
  return (
    <ConfigForm form={form}>
      <ConfigSection id="two-factor-heading" title={t("sectionTitle")} description={t("sectionDescription", { count: withoutTwoFactor })}>
        <SwitchList>
          <SwitchSetting form={form} name="requireTwoFactor" title={t("require")} description={oidcOnly ? t("requireHintOidc") : t("requireHint")} />
        </SwitchList>
      </ConfigSection>
    </ConfigForm>
  );
}
