"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useEditorSection } from "./editor-frame";
import { AppearanceFields, BookingFormFields, ConfirmationFields, PaymentsFields, RecurringFields } from "./fields/booking";
import { LimitsSectionFields, PrivacyFields, RescheduleFields } from "./fields/policies";
import { AvailabilityFields, BasicsFields } from "./fields/setup";
import type { SectionKey } from "./sections";
import { EditorForm, Section, useEditorState } from "./state";

/** Sections whose settings are in the event type's own form (the rest are lists the section's page manages). */
const FORM_SECTIONS: readonly SectionKey[] = [
  "basics", "availability", "booking-form", "confirmation", "appearance", "payments", "recurring", "limits", "reschedule", "privacy",
];
export const hasFormFields = (key: SectionKey) => FORM_SECTIONS.includes(key);

function fieldsOf(key: SectionKey, base: string | null): ReactNode {
  switch (key) {
    case "basics":
      return <BasicsFields />;
    case "availability":
      return <AvailabilityFields base={base} />;
    case "booking-form":
      return <BookingFormFields />;
    case "confirmation":
      return <ConfirmationFields />;
    case "appearance":
      return <AppearanceFields />;
    case "payments":
      return <PaymentsFields />;
    case "recurring":
      return <RecurringFields />;
    case "limits":
      return <LimitsSectionFields />;
    case "reschedule":
      return <RescheduleFields />;
    case "privacy":
      return <PrivacyFields />;
    default:
      return null;
  }
}

/**
 * The event type's form with every section of this editor (`sections`): all stay mounted, so Save
 * sends every field, and only the one the address names shows. A new event type (`base` null) shows
 * Basics alone.
 */
export function EditorSections({ base, sections }: { base: string | null; sections: readonly SectionKey[] }) {
  const routed = useEditorSection();
  const { config } = useEditorState();
  const t = useTranslations("eventTypes.sections");
  const ti = useTranslations("eventTypes.sectionIntros");
  const current = base ? routed : "basics";
  const shown = sections.filter(hasFormFields);
  return (
    <EditorForm base={base} section={current}>
      {shown.map((key) => (
        <Section key={key} id={key} current={current} title={t(key === "payments" && config.team ? "paymentsOnly" : key)} intro={ti(key)}>
          {fieldsOf(key, base)}
        </Section>
      ))}
    </EditorForm>
  );
}

/** The heading of a section whose content is not in the form (its page draws the list). */
export function SectionHeading({ id }: { id: SectionKey }) {
  const t = useTranslations("eventTypes.sections");
  const ti = useTranslations("eventTypes.sectionIntros");
  return (
    <div className="flex flex-col">
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {t(id)}
      </h2>
      <p className="pt-1 text-sm text-muted-foreground">{ti(id)}</p>
    </div>
  );
}
