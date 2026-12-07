"use client";

import { Check, Copy, Link2Off } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField, ConfigFieldRow } from "@/components/config-fields";
import { ConfigCell, ConfigTable } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { RowMenu } from "@/components/overflow-menu";
import { BarLabel } from "@/components/page-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** The Invite sheet's Link part: its defaults (7 days, no limit) and bounds. */
export const LINK_DEFAULTS = { expiresInDays: 7, maxUses: null } as const;
export const LINK_BOUNDS = { days: { min: 1, max: 30 }, uses: { min: 1, max: 1000 } } as const;

export type InviteLinkView = {
  id: string;
  url: string;
  /** Already in the viewer's language and zone. */
  expires: string;
  created: string;
  uses: number;
  maxUses: number | null;
  state: "open" | "expired" | "used-up";
};

/**
 * The Invite sheet's Link part: Expires after (days) and Max uses (empty for no limit). The
 * footer's "Create link" submits it; the new link shows under the members, with Copy.
 */
export function LinkInviteForm({ formId, create }: { formId: string; create: Action }) {
  const t = useTranslations("teamMembers.invite");
  const st = useServerText();
  const [state, action] = useActionState<ActionState, FormData>(create, idle);
  const [days, setDays] = useState(String(LINK_DEFAULTS.expiresInDays));
  const [uses, setUses] = useState("");
  const errors = state.fieldErrors ?? {};
  const payload = { expiresInDays: Number(days), maxUses: uses.trim() === "" ? null : Number(uses) };
  return (
    <form id={formId} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />
      <p className="text-sm text-muted-foreground">{t("linkIntro")}</p>
      <ConfigFieldRow>
        <ConfigField name="invite-link-days" label={t("expires")} hint={t("expiresHint")} error={errors.expiresInDays ? st(errors.expiresInDays) : undefined}>
          <Input
            id="invite-link-days"
            type="number"
            inputMode="numeric"
            min={LINK_BOUNDS.days.min}
            max={LINK_BOUNDS.days.max}
            step={1}
            required
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className={CONFIG_FIELD_CLASS}
            aria-invalid={errors.expiresInDays ? true : undefined}
            aria-describedby={errors.expiresInDays ? "invite-link-days-error" : "invite-link-days-hint"}
          />
        </ConfigField>
        <ConfigField name="invite-link-uses" label={t("maxUses")} hint={t("maxUsesHint")} error={errors.maxUses ? st(errors.maxUses) : undefined}>
          <Input
            id="invite-link-uses"
            type="number"
            inputMode="numeric"
            min={LINK_BOUNDS.uses.min}
            max={LINK_BOUNDS.uses.max}
            step={1}
            placeholder={t("noLimit")}
            value={uses}
            onChange={(e) => setUses(e.target.value)}
            className={CONFIG_FIELD_CLASS}
            aria-invalid={errors.maxUses ? true : undefined}
            aria-describedby={errors.maxUses ? "invite-link-uses-error" : "invite-link-uses-hint"}
          />
        </ConfigField>
      </ConfigFieldRow>
      {state.status === "success" && (
        <Alert variant="success">
          <AlertDescription>{t("linkCreated")}</AlertDescription>
        </Alert>
      )}
      {state.status === "error" && state.message && (
        <Alert variant="destructive">
          <AlertDescription>{st(state.message)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

const GRID = "grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_120px_110px_auto_28px]";
const WIDE = "max-medium:hidden";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard access denied (insecure context or permissions): nothing to confirm.
    return false;
  }
}

/**
 * The team's invite links (an admin's, under the members): the link, when it expires, how often
 * it was used, Copy, and a ⋮ that revokes it after a confirm. Not drawn when there are none.
 */
export function InviteLinks({ links, revoke }: { links: InviteLinkView[]; revoke: (linkId: string) => Promise<void> }) {
  const t = useTranslations("teamMembers.links");
  const [copied, setCopied] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<InviteLinkView | null>(null);
  const [busy, startTransition] = useTransition();
  if (!links.length) return null;
  return (
    <ConfigSection id="invite-links" title={t("title")} description={t("description")}>
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[
          { label: t("columns.link") },
          { label: t("columns.expires"), className: WIDE },
          { label: t("columns.uses"), className: WIDE },
          { label: "" },
          { label: "" },
        ]}
      >
        {links.map((link) => {
          const open = link.state === "open";
          const uses = link.maxUses === null ? t("usesNoLimit", { uses: link.uses }) : t("uses", { uses: link.uses, max: link.maxUses });
          return (
            <div key={link.id} role="row" className={`grid min-h-8 items-center gap-3 border-b border-border px-2 py-1 pointer-coarse:min-h-11 ${GRID}`}>
              <span role="cell" className="flex min-w-0 flex-col">
                <span className={`truncate font-mono text-xs ${open ? "" : "text-muted-foreground line-through"}`} title={link.url}>
                  {link.url}
                </span>
                <span className="truncate text-xs text-muted-foreground medium:hidden">
                  {open ? link.expires : link.state === "expired" ? t("expired") : t("usedUp")} · {uses}
                </span>
              </span>
              <ConfigCell className={`${WIDE} tabular-nums`}>
                {link.state === "expired" ? <Badge variant="chip">{t("expired")}</Badge> : link.expires}
              </ConfigCell>
              <ConfigCell className={`${WIDE} tabular-nums`}>{link.state === "used-up" ? <Badge variant="chip">{t("usedUp")}</Badge> : uses}</ConfigCell>
              <span role="cell">
                {open && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="bar"
                    onClick={async () => {
                      if (await copyText(link.url)) setCopied(link.id);
                    }}
                  >
                    {copied === link.id ? <Check aria-hidden /> : <Copy aria-hidden />}
                    <BarLabel>{copied === link.id ? t("copied") : t("copy")}</BarLabel>
                  </Button>
                )}
              </span>
              <span role="cell" className="flex justify-end">
                <RowMenu label={t("menuLabel", { date: link.created })}>
                  <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => setRevoking(link)}>
                    <Link2Off aria-hidden />
                    {t("revoke")}
                  </DropdownMenuItem>
                </RowMenu>
              </span>
            </div>
          );
        })}
      </ConfigTable>
      <AlertDialog open={revoking !== null} onOpenChange={(open) => !open && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("revokeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("revokeBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => revoking && startTransition(() => revoke(revoking.id))}>
              {t("revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfigSection>
  );
}
