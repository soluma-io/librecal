"use client";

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
  const [timeZone, setTimeZone] = useState(defaultTimeZone);
  return (
    <form id={id} action={action} className="flex flex-col gap-4">
      <FormField label="Name" htmlFor="new-schedule-name">
        <Input id="new-schedule-name" name="name" required maxLength={100} placeholder="Working hours" autoFocus />
      </FormField>
      <FormField label="Time zone" htmlFor="new-schedule-time-zone">
        <Combobox
          id="new-schedule-time-zone"
          name="timeZone"
          options={timeZoneOptions(timeZones)}
          value={timeZone}
          onValueChange={setTimeZone}
          searchPlaceholder="Search time zones…"
        />
      </FormField>
    </form>
  );
}
