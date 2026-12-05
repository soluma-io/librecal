"use client";

import { Code } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { TopBarMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { ViewTabs } from "@/components/shell/view-row";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EmailEmbedPanel } from "@/features/embed/email/email-embed-panel";
import { EMBED_MODES, type EmbedMode, previewUrl, sanitizeEmbedOptions } from "../options";
import { generateSnippet, type SnippetFormat } from "../snippets";
import type { EmbedTarget } from "../target";
import { EmbedCode } from "./embed-code";
import { EmbedPreview } from "./embed-preview";
import { type EmbedDraft, EmbedSettings, INITIAL_DRAFT } from "./embed-settings";

type Tab = EmbedMode | "email";

const TAB_LABELS: Record<Tab, string> = {
  inline: "Inline",
  floating: "Floating button",
  popup: "Popup",
  email: "Email",
};

/** The query parameter that holds the sheet's tab. */
export const EMBED_TAB_PARAM = "embedTab";

export function EmbedSheetView({
  target,
  closeHref,
  appUrl,
}: {
  target: EmbedTarget;
  closeHref: string;
  appUrl: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const [draft, setDraft] = useState<EmbedDraft>(INITIAL_DRAFT);
  const [format, setFormat] = useState<SnippetFormat>("html");
  const [copied, setCopied] = useState(false);

  const tabs: Tab[] = target.booking ? [...EMBED_MODES, "email"] : [...EMBED_MODES];
  const asked = search.get(EMBED_TAB_PARAM);
  const tab: Tab = tabs.find((t) => t === asked) ?? "inline";
  const hrefFor = (t: Tab) => {
    const params = new URLSearchParams(search);
    params.set(EMBED_TAB_PARAM, t);
    return `${pathname}?${params}`;
  };

  const mode: EmbedMode = tab === "email" ? "inline" : tab;
  const options = sanitizeEmbedOptions(draft);
  // iframe and link are alternatives to the inline embed only; the other modes are HTML.
  const effectiveFormat: SnippetFormat = mode === "inline" ? format : "html";
  let code = "";
  let error: string | null = null;
  try {
    code = generateSnippet({ appUrl, target, mode, format: effectiveFormat, options });
  } catch {
    error = "This link can't be embedded. Check the username or slug.";
  }
  // The preview shows the loader in this mode; the iframe/link formats render like inline.
  const previewMode = effectiveFormat === "html" ? mode : "inline";
  const preview = previewUrl({ calLink: target.calLink, mode: previewMode, options });

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access denied (insecure context or permissions): leave the button as it was.
    }
  };

  return (
    <ShellSheet
      icon={Code}
      title="Embed"
      closeHref={closeHref}
      footer={{
        menu: (
          <TopBarMenu label="More actions for Embed">
            <DropdownMenuItem asChild>
              <a href={preview} target="_blank" rel="noopener">
                Open preview
              </a>
            </DropdownMenuItem>
          </TopBarMenu>
        ),
        // The Email tab copies the times picked in its own panel, with that panel's buttons, so the footer has no action there.
        action:
          tab === "email" ? null : (
            // The key hint's muted text is too faint on the ink button, so it takes the button's own text colour.
            <span className="contents [&_kbd]:border-primary-foreground/40 [&_kbd]:text-primary-foreground">
              <SheetAction type="button" onClick={copy}>
                {copied ? "Copied" : "Copy code"}
              </SheetAction>
            </span>
          ),
      }}
    >
      <div className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">{target.label}</p>
        <div className="-mx-4 flex h-[var(--shell-row)] shrink-0 items-center overflow-x-auto border-y border-border bg-background px-4">
          <ViewTabs
            label="Embed type"
            tabs={tabs.map((t) => ({ label: TAB_LABELS[t], href: hrefFor(t), current: t === tab }))}
          />
        </div>
        {tab === "email" ? (
          <EmailEmbedPanel target={target} appUrl={appUrl} />
        ) : (
          <>
            <EmbedSettings mode={mode} target={target} draft={draft} onChange={setDraft} />
            <EmbedPreview url={preview} label={target.label} />
            <EmbedCode
              code={code}
              error={error}
              format={effectiveFormat}
              onFormat={mode === "inline" ? setFormat : undefined}
              showCopy={false}
            />
            <span className="sr-only" aria-live="polite">
              {copied ? "Embed code copied to clipboard" : ""}
            </span>
          </>
        )}
      </div>
    </ShellSheet>
  );
}
