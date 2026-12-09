"use client";

import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { Banner } from "@/components/banner";
import { LOCKABLE_LABELS } from "@/features/teams/schemas";
import { managedNoticeFor } from "./managed";
import { editorPathAt, isSectionKey } from "./sections";

/** Above each section of a managed copy: whose it is, and what on this section follows the team. */
export function ManagedNotice({ team, lockedFields }: { team: string; lockedFields: readonly string[] }) {
  const t = useTranslations("eventTypes.editor");
  const section = editorPathAt(usePathname())?.section;
  const notice = managedNoticeFor(isSectionKey(section) ? section : null, lockedFields);
  const names = "fields" in notice ? notice.fields.map((f) => LOCKABLE_LABELS[f]).join(", ") : "";
  return (
    <Banner tone="info" title={t("managedTitle", { team })}>
      {notice.kind === "url" && t("managedUrl")}
      {notice.kind === "urlAndFields" && t("managedFields", { fields: names })}
      {notice.kind === "fields" && t("managedSectionFields", { fields: names })}
      {notice.kind === "own" && t("managedOwn")}
    </Banner>
  );
}
