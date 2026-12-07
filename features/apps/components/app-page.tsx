"use client";

import { RefreshCw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfigActions, DANGER_BUTTON_CLASS, ReadOnlySetting } from "@/components/config-fields";
import { ConfigCell, ConfigTable } from "@/components/config-list";
import { ConfigPage, ConfigSection } from "@/components/config-page";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { revokeAppAction, rotateAppSecretAction } from "../server/actions";
import type { AppActionState } from "../server/service";
import { APPS_HREF, ScopeList } from "./install-app-page";
import { ShownOnceSecret } from "./shown-once-secret";

/** What the page shows of one app; every time is already written out by the server, in the viewer's language and zone. */
export type AppPageData = {
  app: { id: string; name: string; scopes: readonly string[]; installedOn: string; revokedOn: string | null };
  people: readonly { userId: string; name: string; email: string; lastUsed: string }[];
  writes: readonly {
    id: string;
    at: string;
    atIso: string;
    name: string;
    method: string;
    path: string;
    status: number;
  }[];
  /** How many writes the page lists at most. */
  shown: number;
};

/** Name, Email, Last used; a phone keeps Name and Last used. */
const PEOPLE_GRID = "grid-cols-[minmax(0,1fr)_minmax(0,120px)] medium:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_150px]";
/** Time, Person, Request, Status; a phone keeps Time, Request and Status. */
const WRITES_GRID = "grid-cols-[96px_minmax(0,1fr)_40px] medium:grid-cols-[140px_minmax(0,0.8fr)_minmax(0,1.6fr)_56px]";
const WIDE = "max-medium:hidden";
const ACTION_BUTTON = "h-8 font-normal max-medium:h-11 max-medium:w-full";

function form(appId: string) {
  const data = new FormData();
  data.set("appId", appId);
  return data;
}

/** Rotate secret, then Revoke last and red; each asks first. A new secret shows once above them. */
function AccessActions({ app }: { app: AppPageData["app"] }) {
  const t = useTranslations("integrations.app");
  const serverText = useServerText();
  const router = useRouter();
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<string>();
  const [rotating, startRotate] = useTransition();
  const [revoking, startRevoke] = useTransition();
  const answer = (state: AppActionState) => setError(state.status === "error" ? serverText(state.message) : undefined);
  const rotate = () =>
    startRotate(async () => {
      const state = await rotateAppSecretAction({ status: "idle" }, form(app.id));
      answer(state);
      if (state.status === "success" && state.secret) setSecret(state.secret);
    });
  const revoke = () =>
    startRevoke(async () => {
      const state = await revokeAppAction({ status: "idle" }, form(app.id));
      answer(state);
      if (state.status === "success") router.replace(APPS_HREF);
    });
  return (
    <div className="flex flex-col gap-4">
      {secret && <ShownOnceSecret id="app-secret" label={t("secretLabel")} secret={secret} hint={t("rotated")} />}
      <ConfigActions error={error}>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={rotating || revoking}>
              {rotating ? <Spinner /> : <RefreshCw aria-hidden />}
              {t("rotate")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("rotateTitle", { name: app.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("rotateBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-8 rounded-md">{t("confirmCancel")}</AlertDialogCancel>
              <AlertDialogAction className="h-8 rounded-md" onClick={rotate}>
                {t("rotate")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className={cn(DANGER_BUTTON_CLASS, ACTION_BUTTON)}
              disabled={rotating || revoking}
              data-testid="revoke-app"
            >
              {revoking ? <Spinner /> : <Trash2 aria-hidden />}
              {t("revoke")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("revokeTitle", { name: app.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("revokeBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-8 rounded-md">{t("confirmCancel")}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" className="h-8 rounded-md" onClick={revoke}>
                {t("revoke")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ConfigActions>
    </div>
  );
}

/**
 * One installed app (Administration / Integrations / <name>): its name, its scopes, whom it acted
 * for and when it last did, its latest writes, then Rotate secret and, last in red, Revoke. A
 * revoked app shows when it was revoked and no actions.
 */
export function AppPage({ app, people, writes, shown }: AppPageData) {
  const t = useTranslations("integrations");
  const a = useTranslations("integrations.app");
  return (
    <ConfigPage
      crumbs={[{ label: t("administration") }, { label: t("title"), href: APPS_HREF }, { label: app.name }]}
      title={app.name}
    >
      <ConfigSection
        id="name-heading"
        title={a("nameTitle")}
        description={
          app.revokedOn ? a("revokedOn", { date: app.revokedOn }) : a("installedOn", { date: app.installedOn })
        }
      >
        <ReadOnlySetting id="app-name" label={a("nameLabel")} value={app.name} hideLabel />
      </ConfigSection>
      <ConfigSection id="scopes-heading" title={a("scopesTitle")} description={a("scopesShown")}>
        <ScopeList scopes={app.scopes} />
      </ConfigSection>
      <ConfigSection id="people-heading" title={a("peopleTitle")} description={a("peopleDescription")}>
        <ConfigTable
          label={a("peopleLabel")}
          grid={PEOPLE_GRID}
          columns={[
            { label: a("peopleColumns.name") },
            { label: a("peopleColumns.email"), className: WIDE },
            { label: a("peopleColumns.lastUsed") },
          ]}
          empty={people.length ? undefined : a("peopleEmpty")}
        >
          {people.map((p) => (
            <div
              key={p.userId}
              role="row"
              className={cn(
                "grid min-h-8 items-center gap-3 border-b border-border px-2 pointer-coarse:min-h-11",
                PEOPLE_GRID,
              )}
            >
              <ConfigCell title={p.name}>{p.name}</ConfigCell>
              <ConfigCell title={p.email} className={cn(WIDE, "text-muted-foreground")}>
                {p.email}
              </ConfigCell>
              <ConfigCell className="tabular-nums text-muted-foreground">{p.lastUsed}</ConfigCell>
            </div>
          ))}
        </ConfigTable>
      </ConfigSection>
      <ConfigSection
        id="writes-heading"
        title={a("writesTitle")}
        description={a("writesDescription", { count: shown })}
      >
        <ConfigTable
          label={a("writesLabel")}
          grid={WRITES_GRID}
          columns={[
            { label: a("writesColumns.time") },
            { label: a("writesColumns.person"), className: WIDE },
            { label: a("writesColumns.request") },
            { label: a("writesColumns.status") },
          ]}
          empty={writes.length ? undefined : a("writesEmpty")}
        >
          {writes.map((w) => {
            const request = [w.method, w.path].join(" ");
            return (
              <div
                key={w.id}
                role="row"
                className={cn(
                  "grid min-h-8 items-center gap-3 border-b border-border px-2 pointer-coarse:min-h-11",
                  WRITES_GRID,
                )}
              >
                <ConfigCell className="tabular-nums text-muted-foreground">
                  <time dateTime={w.atIso}>{w.at}</time>
                </ConfigCell>
                <ConfigCell title={w.name} className={WIDE}>
                  {w.name}
                </ConfigCell>
                <ConfigCell title={request} className="font-mono text-xs">
                  {request}
                </ConfigCell>
                <ConfigCell
                  className={cn(
                    "tabular-nums",
                    w.status >= 400 ? "font-semibold text-attention" : "text-muted-foreground",
                  )}
                >
                  {w.status}
                </ConfigCell>
              </div>
            );
          })}
        </ConfigTable>
      </ConfigSection>
      {!app.revokedOn && (
        <ConfigSection id="access-heading" title={a("accessTitle")} description={a("accessDescription")}>
          <AccessActions app={app} />
        </ConfigSection>
      )}
    </ConfigPage>
  );
}
