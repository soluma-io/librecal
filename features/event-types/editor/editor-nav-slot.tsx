import { getTranslations } from "next-intl/server";
import { EditorNav } from "./editor-nav";
import { type EditorKind, editorGroups, type SectionKey, sectionHref } from "./sections";

/** The section's name in the editor's sidebar: a team's Payments has no seats. */
export function sectionLabelKey(key: SectionKey, kind: EditorKind): SectionKey | "paymentsOnly" {
  return key === "payments" && kind.kind === "team" ? "paymentsOnly" : key;
}

/** The editor's sidebar, filled in on the server (the dashboard layout's `@nav` slot renders it). */
export async function EditorNavSlot({ kind, base, back }: { kind: EditorKind; base: string; back: { href: string; label: string } }) {
  const t = await getTranslations("eventTypes.editorNav");
  const ts = await getTranslations("eventTypes.sections");
  const tk = await getTranslations("eventTypes.sectionKeywords");
  const groups = editorGroups(kind).map((g) => ({
    id: g.id,
    label: t(`groups.${g.id}`),
    sections: g.sections.map((key) => ({ key, label: ts(sectionLabelKey(key, kind)), href: sectionHref(base, key), keywords: tk(key) })),
  }));
  return (
    <EditorNav
      label={t("label")}
      back={back}
      groups={groups}
      help={{ href: "/settings/help", label: t("help") }}
      text={{ search: t("search"), noMatch: t("noMatch"), hasErrors: t("hasErrors") }}
    />
  );
}
