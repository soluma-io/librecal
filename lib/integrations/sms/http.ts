import type { FetchLike } from "@/lib/integrations/types";
import { failureFor } from "./twilio";
import type { SmsSender } from "./types";

export type HttpSmsOptions = { url: string; token: string; from?: string | null; fetch: FetchLike };

/** POST {to, from, body} as JSON with a bearer token to the operator's own SMS gateway. */
export function createHttpSender(options: HttpSmsOptions): SmsSender {
  return {
    provider: "http",
    async send({ to, body }) {
      let response: Response;
      try {
        response = await options.fetch(options.url, {
          method: "POST",
          headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ to, from: options.from ?? null, body }),
        });
      } catch (error) {
        return failureFor(error);
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return {
          ok: false,
          permanent: response.status >= 400 && response.status < 500 && response.status !== 429,
          optedOut: false,
          error: `SMS gateway HTTP ${response.status}`,
        };
      }
      const json = (await response.json().catch(() => ({}))) as { id?: unknown };
      return { ok: true, providerId: typeof json.id === "string" ? json.id : "" };
    },
  };
}
