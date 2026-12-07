import { getIPFromHeader } from "@better-auth/core/utils/ip";

/**
 * The client's address: the right-most X-Forwarded-For hop that is not one of our trusted proxies
 * (TRUSTED_PROXIES), the same resolution Better Auth uses, so a client can't choose its own
 * apparent address. When every hop is trusted (a local Docker network) it is the nearest hop.
 * Null without the header.
 */
export function resolveClientIp(headers: Headers | null | undefined, trustedProxies: readonly string[]): string | null {
  const forwarded = headers?.get("x-forwarded-for");
  if (!forwarded) return null;
  return getIPFromHeader(forwarded, { trustedProxies: [...trustedProxies] }) ?? forwarded.split(",").at(-1)?.trim() ?? null;
}
