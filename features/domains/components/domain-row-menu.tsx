"use client";

import { Copy, FileText, Star, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { MakePrimaryDialog, RemoveDomainDialog } from "./domain-dialogs";
import type { DomainRowView } from "./view";

/**
 * A domain row's ⋮: its DNS records (a custom domain's sheet), Make primary (a host that serves
 * and isn't), Copy address (every row, so no row has an empty ⋮), and Remove (a custom domain).
 * Make primary and Remove ask first.
 */
export function DomainRowMenu({ domain, recordsHref, signIn }: {
  domain: Pick<DomainRowView, "host" | "kind" | "isPrimary" | "serving">;
  recordsHref: string;
  /** The organization's own subdomain: where people sign in, and the primary after a primary custom domain is removed. */
  signIn: string | null;
}) {
  const t = useTranslations("domains.menu");
  const router = useRouter();
  const [dialog, setDialog] = useState<"primary" | "remove" | null>(null);
  const custom = domain.kind === "custom";
  const done = () => {
    setDialog(null);
    router.refresh();
  };
  return (
    <>
      <RowMenu label={domain.host}>
        {custom && (
          <DropdownMenuItem asChild>
            <Link href={recordsHref} scroll={false}>
              <FileText aria-hidden />
              {t("records")}
            </Link>
          </DropdownMenuItem>
        )}
        {domain.serving && !domain.isPrimary && (
          <DropdownMenuItem onSelect={() => setDialog("primary")}>
            <Star aria-hidden />
            {t("makePrimary")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={async () => {
            try {
              await navigator.clipboard.writeText(domain.host);
            } catch {
              // Clipboard access denied (insecure context or permissions): nothing to confirm.
            }
          }}
        >
          <Copy aria-hidden />
          {t("copy")}
        </DropdownMenuItem>
        {custom && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog("remove")}>
              <Trash2 aria-hidden />
              {t("remove")}
            </DropdownMenuItem>
          </>
        )}
      </RowMenu>
      {domain.serving && !domain.isPrimary && (
        <MakePrimaryDialog host={domain.host} signIn={signIn} open={dialog === "primary"} onOpenChange={(open) => setDialog(open ? "primary" : null)} onDone={done} />
      )}
      {custom && (
        <RemoveDomainDialog
          host={domain.host}
          isPrimary={domain.isPrimary}
          fallback={signIn}
          open={dialog === "remove"}
          onOpenChange={(open) => setDialog(open ? "remove" : null)}
          onDone={done}
        />
      )}
    </>
  );
}
