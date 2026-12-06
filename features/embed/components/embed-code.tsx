"use client";

import { useTranslations } from "next-intl";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CopyButton } from "@/features/dashboard/components/copy-button";
import { SNIPPET_FORMATS, type SnippetFormat } from "../snippets";

/** The generated code, a format switch (HTML · iframe · Link) when `onFormat` is given, and "Copy code". */
export function EmbedCode({
  code,
  error,
  format,
  onFormat,
  showCopy = true,
}: {
  code: string;
  error: string | null;
  format: SnippetFormat;
  /** Only inline embeds have iframe/link alternatives; leave out to hide the switch. */
  onFormat?: (format: SnippetFormat) => void;
  /** False where the surrounding sheet carries "Copy code" in its footer. */
  showCopy?: boolean;
}) {
  const t = useTranslations("embed");
  return (
    <section aria-label={t("code.label")} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onFormat ? (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            aria-label={t("code.formatLabel")}
            value={format}
            onValueChange={(v) => v && onFormat(v as SnippetFormat)}
          >
            {SNIPPET_FORMATS.map((f) => (
              <ToggleGroupItem key={f} value={f} className="h-9 px-3 md:h-8">
                {t(`code.format.${f}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <span />
        )}
        {showCopy && (
          <CopyButton
            value={code}
            copiedMessage={t("sheet.codeCopied")}
            disabled={!code}
            className="h-10 rounded-md px-3.5 text-sm md:h-9"
          >
            {t("code.copy")}
          </CopyButton>
        )}
      </div>
      {onFormat && <p className="text-xs text-muted-foreground">{t(`code.hint.${format}`)}</p>}
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/40 p-3 text-[13px] text-destructive">
          {error}
        </p>
      ) : (
        <pre
          tabIndex={0}
          aria-label={t("code.embedCode")}
          className="max-h-52 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground"
        >
          <code>{code}</code>
        </pre>
      )}
    </section>
  );
}
