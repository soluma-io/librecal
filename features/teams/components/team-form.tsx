"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { slugify } from "@/features/event-types/schemas";
import type { ActionState } from "@/lib/actions";
import { PayloadForm } from "./payload-form";

type TeamValues = { name: string; slug: string };

/** Create a team (TEAM-001); its Settings tab edits it (team-settings.tsx). */
export function TeamForm({
  action,
  appUrl,
  submitLabel,
  stacked = false,
  formId,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  appUrl: string;
  submitLabel: string;
  /** One field per row (narrow cards). */
  stacked?: boolean;
  /** Submitted by a button elsewhere (the sheet footer, the top bar) through `form=`. */
  formId?: string;
}) {
  const t = useTranslations("teams.form");
  const [values, setValues] = useState<TeamValues>({ name: "", slug: "" });
  const [slugTouched, setSlugTouched] = useState(false);
  const address = `${appUrl}/team/${values.slug || "…"}`;
  const set = (patch: Partial<TeamValues>) => setValues((v) => ({ ...v, ...patch }));
  return (
    <PayloadForm action={action} payload={values} submitLabel={submitLabel} formId={formId}>
      {(errors) => (
        <div className={stacked ? "grid gap-4" : "grid max-w-[46rem] gap-4 medium:grid-cols-2"}>
          <FormField label={t("teamName")} htmlFor="team-name" error={errors.name}>
            <Input
              id="team-name"
              value={values.name}
              required
              maxLength={100}
              onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
            />
          </FormField>
          <FormField
            label={t("teamUrl")}
            htmlFor="team-slug"
            error={errors.slug}
            hint={address}
          >
            <Input
              id="team-slug"
              value={values.slug}
              required
              maxLength={64}
              onChange={(e) => {
                setSlugTouched(true);
                set({ slug: e.target.value });
              }}
            />
          </FormField>
        </div>
      )}
    </PayloadForm>
  );
}
