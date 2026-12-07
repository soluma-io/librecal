/** The header naming the person an app acts for (see lib/api/auth.ts). */
export const ACT_AS_HEADER = "meetpad-act-as";

/** The same header as LibreCal 0.11 and earlier named it; still accepted so existing clients keep working. */
export const LEGACY_ACT_AS_HEADER = "librecal-act-as";

/** The act-as value: Meetpad-Act-As first, then the older LibreCal-Act-As. */
export function actAsHeader(headers: Headers): string | null {
  return headers.get(ACT_AS_HEADER) ?? headers.get(LEGACY_ACT_AS_HEADER);
}
