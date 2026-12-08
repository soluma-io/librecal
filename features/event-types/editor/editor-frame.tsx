"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { SECTION_LINK_CLASS, SECTION_NAV_CLASS } from "@/components/section-layout";
import { cn } from "@/lib/cn";
import { EditorPreview } from "./preview";
import { hasFormFields, isSectionKey, type SectionKey } from "./sections";

/** The settings column's width beside the preview; alone (a narrow frame) it is a form's ≤ 760 px. */
export const SETTINGS_WIDTH = 600;
/** From this frame width the preview sits beside the settings; below it, a Settings | Preview tab row. */
export const SPLIT_FROM = 1120;

type Layout = "auto" | "split" | "tabs";

/** The section shown: the address' segment under the editor's layout. */
export function useEditorSection(): SectionKey | null {
  const segment = useSelectedLayoutSegment();
  return segment && isSectionKey(segment) ? segment : null;
}

/**
 * The event type editor's page (docs/04-development/ui-shell.md, kind `editor`): the top bar, then a
 * fixed-width settings column with its save bar at the foot and the live preview beside it, sticky
 * under the top bar. A frame narrower than SPLIT_FROM shows one of them at a time, picked in a
 * "Settings | Preview" tab row under the top bar; the preview is never squeezed.
 *
 * The split follows the frame's own width (an open side panel narrows it), measured, not a container
 * query: a query container is the containing block of fixed descendants, and the sheets opened from
 * a section (a workflow, the embed code) are fixed. Before it is measured, the window's width stands
 * in for it.
 */
export function EditorFrame({ header, footer, form, children }: {
  header: ReactNode;
  /** The EditorFooter. */
  footer: ReactNode;
  /** The EditorForm with every section. */
  form: ReactNode;
  /** What the section's own page adds under its fields (a list it manages, a sheet). */
  children: ReactNode;
}) {
  const t = useTranslations("eventTypes.editorFrame");
  const section = useEditorSection();
  const frame = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>("auto");
  const [view, setView] = useState<"settings" | "preview">("settings");

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => setLayout(el.clientWidth >= SPLIT_FROM ? "split" : "tabs");
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const tabs = layout === "tabs";
  return (
    <div
      ref={frame}
      data-page-kind="editor"
      data-layout={layout}
      data-view={tabs ? view : undefined}
      className="group/editor flex w-full min-w-0 flex-1 flex-col"
    >
      {header}
      <div
        role="tablist"
        aria-label={t("views")}
        data-shell="editor-views"
        className={cn(SECTION_NAV_CLASS, "group-data-[layout=split]/editor:hidden min-[1376px]:group-data-[layout=auto]/editor:hidden")}
      >
        {(["settings", "preview"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            id={`editor-view-${v}`}
            aria-selected={view === v}
            aria-controls={v === "settings" ? "editor-settings" : "editor-preview"}
            onClick={() => setView(v)}
            className={cn(SECTION_LINK_CLASS, "aria-selected:text-foreground aria-selected:shadow-[inset_0_-1px_0_var(--foreground)]")}
          >
            {t(v)}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 gap-8 px-4 pt-4">
        <div
          id="editor-settings"
          data-shell="content"
          className={cn(
            "flex w-full min-w-0 max-w-[760px] flex-col group-data-[view=preview]/editor:hidden",
            "group-data-[layout=split]/editor:w-[600px] group-data-[layout=split]/editor:shrink-0",
            "min-[1376px]:group-data-[layout=auto]/editor:w-[600px] min-[1376px]:group-data-[layout=auto]/editor:shrink-0",
          )}
        >
          <div className="flex flex-col gap-8 pb-8">
            {/* Mounted on every section, so what is typed stays; out of the flow where it has no fields. */}
            <div className={section !== null && !hasFormFields(section) ? "hidden" : "contents"}>
              {form}
            </div>
            {children}
          </div>
          {footer}
        </div>
        <aside
          id="editor-preview"
          aria-label={t("preview")}
          className={cn(
            "hidden min-w-0 flex-1 pb-6 group-data-[view=preview]/editor:block",
            "group-data-[layout=split]/editor:sticky group-data-[layout=split]/editor:top-[calc(var(--shell-bar)+16px)] group-data-[layout=split]/editor:block group-data-[layout=split]/editor:self-start",
            "min-[1376px]:group-data-[layout=auto]/editor:block",
          )}
        >
          <EditorPreview section={section} />
        </aside>
      </div>
    </div>
  );
}

/**
 * Part of the settings column drawn by the editor's layout, shown on one section only: it stays
 * mounted on the others, so what is typed in it (a team's hosts) survives moving between sections.
 */
export function SectionOnly({ section, children }: { section: SectionKey; children: ReactNode }) {
  return <div className={useEditorSection() === section ? "contents" : "hidden"}>{children}</div>;
}
