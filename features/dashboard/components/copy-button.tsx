"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type CopyButtonProps = Omit<ComponentProps<typeof Button>, "onClick" | "children"> & {
  value: string;
  /** Visible text; leave out for an icon-only button (then pass `aria-label`). */
  children?: ReactNode;
  iconClassName?: string;
  /** Screen-reader announcement after copying. */
  copiedMessage?: string;
};

/** Copies `value` to the clipboard and confirms with a check mark for two seconds. */
export function CopyButton({
  value,
  children,
  iconClassName = "size-4",
  copiedMessage,
  "aria-label": ariaLabel,
  ...props
}: CopyButtonProps) {
  const t = useTranslations();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const Icon = copied ? Check : Copy;
  return (
    <Button
      type="button"
      aria-label={ariaLabel && copied ? t("common.copied") : ariaLabel}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          // Clipboard access denied (insecure context or permissions): leave the button as it was.
        }
      }}
      {...props}
    >
      <Icon className={iconClassName} aria-hidden />
      {children && (copied ? t("common.copied") : children)}
      <span className="sr-only" aria-live="polite">
        {copied ? (copiedMessage ?? t("ui.copyButton.copiedToClipboard")) : ""}
      </span>
    </Button>
  );
}
