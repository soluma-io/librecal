"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";

/** The new-schedule sheet's body: a name and a time zone. Its action sits in the sheet's footer (`form` = `id`). */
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
    <form id={id} action={action} className="flex flex-col gap-4">
      <FormField label={t("name")} htmlFor="new-schedule-name">
        <Input id="new-schedule-name" name="name" required maxLength={100} placeholder={t("namePlaceholder")} autoFocus />
      </FormField>
      <FormField label={t("timeZone")} htmlFor="new-schedule-time-zone">
        <Combobox
          id="new-schedule-time-zone"
          name="timeZone"
          options={timeZoneOptions(timeZones)}
          value={timeZone}
          onValueChange={setTimeZone}
          searchPlaceholder={t("searchTimeZones")}
        />
      </FormField>
    </form>
  );
}
