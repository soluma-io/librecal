"use client";

import { Building2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type ReactNode, useActionState, useEffect, useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField, SwitchList } from "@/components/config-fields";
import { TopBarMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import type { DelegationProviderId } from "../schemas";
import {
  addDelegationAction,
  checkDelegationAction,
  type DelegationActionState,
  removeDelegationAction,
  updateDelegationAction,
} from "../server/actions";

const FORM_ID = "delegation-form";
const idle: DelegationActionState = { status: "idle" };

/** What the sheet shows of a saved delegation: never its key. */
export type DelegationSummary = {
  id: string;
  provider: DelegationProviderId;
  domain: string;
  clientLabel: string;
  enabled: boolean;
  people: number;
  failing: number;
  /** Already written in the viewer's language and zone, or null when never checked. */
  lastChecked: string | null;
  lastError: string | null;
};

type KeyFields = { keyJson: string; tenantId: string; clientId: string; clientSecret: string };
const NO_KEY: KeyFields = { keyJson: "", tenantId: "", clientId: "", clientSecret: "" };

/** The key as the schema wants it, or undefined when nothing was entered (an edit that keeps the key). */
function keyOf(provider: DelegationProviderId, fields: KeyFields) {
  if (provider === "google") return fields.keyJson.trim() ? { provider, keyJson: fields.keyJson } : undefined;
  const { tenantId, clientId, clientSecret } = fields;
  return tenantId || clientId || clientSecret ? { provider, tenantId, clientId, clientSecret } : undefined;
}

/**
 * Administration > Integrations > Calendars, the sheet (INT-020). New: the provider, the domain
 * and the key, with the provider's setup steps. Saved: the client, the On switch and a new key
 * (empty keeps the old one), "Check access" for one address, Remove in the ⋮. Save is in the
 * footer; saving and removing return to `closeHref`.
 */
export function DelegationSheet({ delegation, googleScopes, closeHref }: {
  delegation: DelegationSummary | null; googleScopes: readonly string[]; closeHref: string;
}) {
  const t = useTranslations("integrations.delegations.sheet");
  const tList = useTranslations("integrations.delegations");
  const st = useServerText();
  const router = useRouter();
  const [provider, setProvider] = useState<DelegationProviderId>(delegation?.provider ?? "google");
  const [domain, setDomain] = useState("");
  const [enabled, setEnabled] = useState(delegation?.enabled ?? true);
  const [fields, setFields] = useState<KeyFields>(NO_KEY);
  const [confirming, setConfirming] = useState(false);
  const [removing, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string>();
  const [state, action] = useActionState<DelegationActionState, FormData>(
    delegation ? updateDelegationAction.bind(null, delegation.id) : addDelegationAction,
    idle,
  );
  useEffect(() => {
    if (state.status === "success") router.replace(closeHref, { scroll: false });
  }, [state, router, closeHref]);

  const errors = state.fieldErrors ?? {};
  // A new delegation's key fields sit at the top of the payload; a replaced key's under `key.`.
  const error = (field: string) => {
    const message = errors[field] ?? errors[`key.${field}`];
    return message ? st(message) : undefined;
  };
  const payload = delegation
    ? { enabled, ...(keyOf(provider, fields) ? { key: keyOf(provider, fields) } : {}) }
    : { provider, domain, ...(provider === "google" ? { keyJson: fields.keyJson } : { tenantId: fields.tenantId, clientId: fields.clientId, clientSecret: fields.clientSecret }) };
  const set = (name: keyof KeyFields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [name]: e.target.value }));

  const remove = () =>
    startRemove(async () => {
      if (!delegation) return;
      const result = await removeDelegationAction(delegation.id);
      if (result.status === "success") router.replace(closeHref, { scroll: false });
      else setRemoveError(result.message);
    });

  return (
    <ShellSheet
      icon={Building2}
      title={delegation ? delegation.domain : t("newTitle")}
      closeHref={closeHref}
      footer={{
        menu: delegation && (
          <TopBarMenu label={t("moreActions")}>
            <DropdownMenuItem variant="destructive" disabled={removing} onSelect={() => setConfirming(true)}>
              {t("remove")}
            </DropdownMenuItem>
          </TopBarMenu>
        ),
        action: <SheetAction form={FORM_ID}>{delegation ? t("save") : t("add")}</SheetAction>,
      }}
    >
      <div className="flex flex-col gap-6">
        <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
          <input type="hidden" name="payload" value={JSON.stringify(payload)} />
          {delegation ? (
            <SavedDelegation delegation={delegation} enabled={enabled} onEnabled={setEnabled} />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{t("intro")}</p>
              <ConfigField name="delegation-provider" label={t("provider")}>
                <Select
                  value={provider}
                  onValueChange={(v) => {
                    setProvider(v as DelegationProviderId);
                    setFields(NO_KEY);
                  }}
                >
                  <SelectTrigger id="delegation-provider" className={CONFIG_FIELD_CLASS}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="google">{tList("providers.google")}</SelectItem>
                    <SelectItem value="microsoft">{tList("providers.microsoft")}</SelectItem>
                  </SelectContent>
                </Select>
              </ConfigField>
              <ConfigField name="delegation-domain" label={t("domain")} hint={t("domainHint")} error={error("domain")}>
                <Input
                  id="delegation-domain"
                  value={domain}
                  required
                  autoFocus
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t("domainPlaceholder")}
                  className={CONFIG_FIELD_CLASS}
                  aria-invalid={errors.domain ? true : undefined}
                  onChange={(e) => setDomain(e.target.value)}
                />
              </ConfigField>
            </>
          )}

          {delegation && <h3 className="pt-2 text-sm font-semibold">{t("replaceKey")}</h3>}
          {provider === "google" ? (
            <GoogleKey value={fields.keyJson} onChange={(keyJson) => setFields((f) => ({ ...f, keyJson }))} error={error("keyJson")} optional={!!delegation} />
          ) : (
            <>
              <KeyInput id="tenantId" label={t("tenantId")} value={fields.tenantId} onChange={set("tenantId")} error={error("tenantId")} required={!delegation} />
              <KeyInput id="clientId" label={t("clientId")} value={fields.clientId} onChange={set("clientId")} error={error("clientId")} required={!delegation} />
              <KeyInput
                id="clientSecret"
                label={t("clientSecret")}
                value={fields.clientSecret}
                onChange={set("clientSecret")}
                error={error("clientSecret")}
                required={!delegation}
                secret
                hint={delegation ? t("replaceKeyHint") : t("secretHint")}
              />
            </>
          )}
          {state.status === "error" && state.message && (
            <Alert variant="destructive">
              <AlertDescription>{st(state.message)}</AlertDescription>
            </Alert>
          )}
        </form>

        {delegation && <CheckAccess delegationId={delegation.id} domain={delegation.domain} />}
        <SetupSteps provider={provider} googleScopes={googleScopes} />
        {removeError && (
          <Alert variant="destructive">
            <AlertDescription>{st(removeError)}</AlertDescription>
          </Alert>
        )}
      </div>

      {delegation && (
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("removeTitle", { domain: delegation.domain })}</AlertDialogTitle>
              <AlertDialogDescription>{t("removeBody", { count: delegation.people })}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" className="h-8 rounded-md" onClick={remove}>
                {t("removeConfirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </ShellSheet>
  );
}

function KeyInput({ id, label, value, onChange, error, required, secret, hint }: {
  id: string; label: string; value: string; onChange: (e: { target: { value: string } }) => void;
  error?: string; required?: boolean; secret?: boolean; hint?: ReactNode;
}) {
  return (
    <ConfigField name={`delegation-${id}`} label={label} error={error} hint={hint}>
      <Input
        id={`delegation-${id}`}
        type={secret ? "password" : "text"}
        value={value}
        required={required}
        autoComplete="off"
        spellCheck={false}
        className={`${CONFIG_FIELD_CLASS} font-mono text-xs`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `delegation-${id}-error` : hint ? `delegation-${id}-hint` : undefined}
        onChange={onChange}
      />
    </ConfigField>
  );
}

/** The service account's JSON key: a file to pick, or the text pasted. Read in the browser, sent once. */
function GoogleKey({ value, onChange, error, optional }: { value: string; onChange: (text: string) => void; error?: string; optional: boolean }) {
  const t = useTranslations("integrations.delegations.sheet");
  const [fileName, setFileName] = useState<string>();
  return (
    <ConfigField name="delegation-keyJson" label={t("keyJson")} hint={optional ? t("replaceKeyHint") : t("keyHint")} error={error}>
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" className="h-8 font-normal max-medium:h-10">
          <label htmlFor="delegation-key-file" className="cursor-pointer">
            {t("uploadKey")}
          </label>
        </Button>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{fileName ?? t("orPaste")}</span>
        <input
          id="delegation-key-file"
          type="file"
          accept="application/json,.json"
          className="sr-only"
          data-testid="delegation-key-file"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setFileName(file.name);
            onChange(await file.text());
          }}
        />
      </div>
      <Textarea
        id="delegation-keyJson"
        rows={4}
        value={value}
        spellCheck={false}
        autoComplete="off"
        placeholder={t("keyPlaceholder")}
        className="font-mono text-xs"
        aria-label={t("pasteKey")}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setFileName(undefined);
          onChange(e.target.value);
        }}
      />
    </ConfigField>
  );
}

/** A saved delegation: the client its key belongs to, how many people it connected, and the On switch. */
function SavedDelegation({ delegation, enabled, onEnabled }: { delegation: DelegationSummary; enabled: boolean; onEnabled: (on: boolean) => void }) {
  const t = useTranslations("integrations.delegations.sheet");
  const tList = useTranslations("integrations.delegations");
  const st = useServerText();
  const rows: [string, ReactNode][] = [
    [t("provider"), tList(`providers.${delegation.provider}`)],
    [t("client"), <span key="client" className="font-mono text-xs">{delegation.clientLabel}</span>],
    [t("people"), delegation.failing ? tList("peopleFailing", { people: delegation.people, failing: delegation.failing }) : String(delegation.people)],
    [t("lastCheck"), delegation.lastChecked ?? tList("never")],
  ];
  return (
    <>
      <dl className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-x-3 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 truncate">{value}</dd>
          </div>
        ))}
      </dl>
      {delegation.lastError && (
        <Alert variant="destructive" data-testid="delegation-last-error">
          <AlertDescription>{st(delegation.lastError)}</AlertDescription>
        </Alert>
      )}
      <SwitchList>
        <div className="flex min-h-14 items-center gap-3 px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <label htmlFor="delegation-enabled" className="text-sm font-medium">{t("enabled")}</label>
            <span id="delegation-enabled-hint" className="text-xs text-muted-foreground">{t("enabledHint")}</span>
          </div>
          <Switch id="delegation-enabled" checked={enabled} onCheckedChange={onEnabled} aria-describedby="delegation-enabled-hint" />
        </div>
      </SwitchList>
    </>
  );
}

/** "Check access": a token for one address in the domain and that person's calendar list. */
function CheckAccess({ delegationId, domain }: { delegationId: string; domain: string }) {
  const t = useTranslations("integrations.delegations.sheet");
  const st = useServerText();
  const [state, action, pending] = useActionState<DelegationActionState, FormData>(checkDelegationAction.bind(null, delegationId), idle);
  const fieldError = state.fieldErrors?.email;
  return (
    <form action={action} className="flex flex-col gap-3" aria-labelledby="delegation-check-heading">
      <div className="flex flex-col gap-1">
        <h3 id="delegation-check-heading" className="text-sm font-semibold">{t("checkTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("checkDescription")}</p>
      </div>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <ConfigField name="delegation-check-email" label={t("checkEmail")} error={fieldError ? st(fieldError) : undefined}>
            <Input
              id="delegation-check-email"
              name="email"
              type="email"
              required
              placeholder={t("checkPlaceholder", { domain })}
              className={CONFIG_FIELD_CLASS}
              aria-invalid={fieldError ? true : undefined}
            />
          </ConfigField>
        </div>
        <Button type="submit" variant="outline" disabled={pending} className="h-8 font-normal max-medium:h-10">
          {t("check")}
        </Button>
      </div>
      {state.status !== "idle" && state.message && !fieldError && (
        <Alert variant={state.status === "success" ? "success" : "destructive"} role="status" data-testid="delegation-check-result">
          <AlertDescription>{st(state.message)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

/** What to set up at the provider first, in a few steps. */
function SetupSteps({ provider, googleScopes }: { provider: DelegationProviderId; googleScopes: readonly string[] }) {
  const t = useTranslations("integrations.delegations.setup");
  const steps = provider === "google" ? [t("google1"), t("google2"), t("google3")] : [t("microsoft1"), t("microsoft2"), t("microsoft3")];
  return (
    <section className="flex flex-col gap-2 rounded-md bg-muted/50 p-3 text-xs" aria-labelledby="delegation-setup-heading">
      <h3 id="delegation-setup-heading" className="text-sm font-semibold">
        {provider === "google" ? t("googleTitle") : t("microsoftTitle")}
      </h3>
      <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-muted-foreground">
        {steps.map((step, i) => (
          <li key={i}>
            {step}
            {provider === "google" && i === 1 && (
              <code className="mt-1 block break-all rounded bg-background px-2 py-1 font-mono text-[11px] text-foreground">{googleScopes.join(",")}</code>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
