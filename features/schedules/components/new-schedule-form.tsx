"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

/** The schedule pages' fields: the field fill, white while focused. */
export const SCHEDULE_FIELD_CLASS = cn(CONFIG_FIELD_CLASS, "border-border bg-muted focus-visible:bg-background");

/** The new-schedule sheet's body: a name and a time zone. Its Save sits in the sheet's footer (`form` = `id`). */
export function NewScheduleForm({
  id,
  action,
  timeZones,
  defaultTimeZone,
}: {
  id: string;
  action: (formData: FormData) => Promise<void>;
  timeZones: string[];
  defaultTimeZone: string;
}) {
  const t = useTranslations("availability.newSchedule");
  const [timeZone, setTimeZone] = useState(defaultTimeZone);
  return (
    <form id={id} action={action} className="flex flex-col gap-3.5">
      <ConfigField name="new-schedule-name" label={t("name")}>
        <Input
          id="new-schedule-name"
          name="name"
          required
          maxLength={100}
          placeholder={t("namePlaceholder")}
          autoFocus
          className={SCHEDULE_FIELD_CLASS}
        />
      </ConfigField>
      <ConfigField name="new-schedule-time-zone" label={t("timeZone")}>
        <Combobox
          id="new-schedule-time-zone"
          name="timeZone"
          options={timeZoneOptions(timeZones)}
          value={timeZone}
          onValueChange={setTimeZone}
          searchPlaceholder={t("searchTimeZones")}
          className={SCHEDULE_FIELD_CLASS}
        />
      </ConfigField>
    </form>
  );
}
