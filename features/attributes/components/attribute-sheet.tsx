"use client";

import { Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { AttributeFields, useAttributeForm } from "./attribute-form";

const FORM_ID = "new-attribute-form";

/**
 * New attribute (rules 2, 3, 10, 11), opened from the top bar: name, key (filled from the name
 * until edited), type, and for a select its options. Create in the footer (Mod+Enter); creating
 * returns to the list, where the new row opens the attribute's own page.
 */
export function NewAttributeSheet({ teamId, closeHref }: { teamId: string; closeHref: string }) {
  const t = useTranslations("attributes.sheet");
  const router = useRouter();
  const form = useAttributeForm(teamId, null, () => router.replace(closeHref, { scroll: false }));
  return (
    <ShellSheet icon={Tags} title={t("newTitle")} closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>{t("create")}</SheetAction> }}>
      <AttributeFields form={form} formId={FORM_ID} autoFocus />
    </ShellSheet>
  );
}
