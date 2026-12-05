"use client";

import { Calendar } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CaldavForm, IcsFeedForm, type PresetKey } from "./connect-forms";
import { CALENDARS_PATH } from "./display";


/** The three ways to connect a calendar, the sheet's "How". */
export type ConnectHow = "caldav" | "signin" | "feed";

type ConnectContextValue = {
  /** Message of the last successful connect, shown under the bars. */
  message: string | null;
  /** A connect worked: say so and close the sheet, so the refreshed list behind it can be read. */
  connected: (message: string) => void;
};

const ConnectContext = createContext<ConnectContextValue | null>(null);

function useConnect(): ConnectContextValue {
  const value = useContext(ConnectContext);
  if (!value) throw new Error("useConnect must be used inside <ConnectProvider>");
  return value;
}

/** Holds the last connect's message across the sheet closing. */
export function ConnectProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();
  const connected = useCallback(
    (text: string) => {
      setMessage(text);
      router.replace(CALENDARS_PATH, { scroll: false });
    },
    [router],
  );
  const value = useMemo(() => ({ message, connected }), [message, connected]);
  return <ConnectContext.Provider value={value}>{children}</ConnectContext.Provider>;
}

/** Success message of the last connect ("Calendar connected.", "Feed added."). */
export function ConnectStatus() {
  const { message } = useConnect();
  if (!message) return null;
  return (
    <Alert variant="success">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export const logoClass = "flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-foreground";

export type SignInTile = { id: string; name: string; mark: string };

const FORM_ID = "connect-calendar-form";

/** Providers that sign in through their own page: pick one, and the footer's Connect goes there. */
function SignInForm({ tiles, hints }: { tiles: SignInTile[]; hints: { id: string; name: string; hint: string }[] }) {
  const [picked, setPicked] = useState(tiles[0]?.id ?? "");
  return (
    <form id={FORM_ID} method="get" action={picked ? `/api/integrations/${picked}/connect` : undefined} className="flex flex-col gap-3">
      {tiles.length === 0 ? (
        <p className="text-xs text-muted-foreground">No sign-in providers are set up on this instance. Use CalDAV or a .ics feed.</p>
      ) : (
        <RadioGroup value={picked} onValueChange={setPicked} aria-label="Sign in with" className="gap-2">
          {tiles.map((tile) => (
            <label key={tile.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm">
              <RadioGroupItem value={tile.id} aria-label={`Connect ${tile.name}`} />
              <span className={logoClass} aria-hidden>
                {tile.mark}
              </span>
              <span className="font-medium">{tile.name}</span>
            </label>
          ))}
        </RadioGroup>
      )}
      {hints.map((h) => (
        <p key={h.id} className="text-xs text-muted-foreground">
          <strong>{h.name}</strong> is hidden because it isn&apos;t configured. {h.hint}
        </p>
      ))}
    </form>
  );
}

/** `?sheet=connect`: choose how, fill that way's fields, Connect in the footer. */
export function ConnectSheet({ how: initialHow, preset, signIn, hints }: { how: ConnectHow; preset: PresetKey; signIn: SignInTile[]; hints: { id: string; name: string; hint: string }[] }) {
  const { connected } = useConnect();
  const router = useRouter();
  const [how, setHow] = useState<ConnectHow>(initialHow);
  // The top bar's and rows' menus change ?how= while the sheet is open: follow the URL.
  const [seenHow, setSeenHow] = useState<ConnectHow>(initialHow);
  if (seenHow !== initialHow) {
    setSeenHow(initialHow);
    setHow(initialHow);
  }
  const pick = (next: ConnectHow) => {
    setHow(next);
    setSeenHow(next);
    router.replace(`${CALENDARS_PATH}?sheet=connect&how=${next}`, { scroll: false });
  };
  return (
    <ShellSheet
      icon={Calendar}
      title="Connect a calendar"
      closeHref={CALENDARS_PATH}
      footer={{ action: <SheetAction form={FORM_ID}>Connect</SheetAction> }}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span id="connect-how" className="text-xs font-medium text-muted-foreground">
            How
          </span>
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            value={how}
            onValueChange={(next) => next && pick(next as ConnectHow)}
            aria-labelledby="connect-how"
            className="w-full"
          >
            <ToggleGroupItem value="caldav" className="flex-1">
              CalDAV
            </ToggleGroupItem>
            <ToggleGroupItem value="signin" className="flex-1">
              Sign in
            </ToggleGroupItem>
            <ToggleGroupItem value="feed" className="flex-1">
              .ics feed
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        {how === "caldav" && <CaldavForm key={preset} id={FORM_ID} initialPreset={preset} onConnected={connected} />}
        {how === "signin" && <SignInForm tiles={signIn} hints={hints} />}
        {how === "feed" && <IcsFeedForm id={FORM_ID} onConnected={connected} />}
      </div>
    </ShellSheet>
  );
}
