import { timingSafeEqual } from "node:crypto";
import type { z } from "zod";
import { ORGANIZATION_ID_PATTERN } from "@/db/schema/organization";
import { getEnv } from "@/lib/env";
import { isMultiTenant } from "@/lib/tenant/mode";
import { PlatformError } from "./organizations";

/**
 * Shared pieces of the platform API's route handlers (`/api/platform/v1`, ADR-0023, Stage 5): the
 * bearer check, JSON answers and how service errors map to statuses.
 */

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export const notFound = () => json({ error: "Not found" }, 404);

function sameToken(request: Request, token: string): boolean {
  const given = Buffer.from(/^Bearer\s+(.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Null when the caller may go on; else the answer. The API exists only on a server with several
 * organizations that has PLATFORM_API_TOKEN set: anywhere else it answers 404, as if it weren't there.
 */
export function refusePlatformRequest(request: Request): Response | null {
  const token = getEnv().PLATFORM_API_TOKEN;
  if (!isMultiTenant() || !token) return notFound();
  if (!sameToken(request, token)) return json({ error: "Unauthorized" }, 401);
  return null;
}

/** An organization id from the path, or null when it can't be one. */
export function organizationIdParam(value: string): string | null {
  return ORGANIZATION_ID_PATTERN.test(value) ? value : null;
}

/** The request's JSON body checked against `schema`, or the 400 answer. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: Response }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, response: json({ error: "Invalid JSON" }, 400) };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 10).map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`);
    return { ok: false, response: json({ error: "Invalid body", issues }, 400) };
  }
  return { ok: true, data: parsed.data };
}

const STATUS_OF: Record<PlatformError["code"], number> = { invalid: 400, not_found: 404, conflict: 409, entitlement: 403 };

/** The answer for a service error: PlatformError by its code, a unique violation as a conflict. Else null. */
export function errorResponse(error: unknown): Response | null {
  if (error instanceof PlatformError) return json({ error: error.message, code: error.code }, STATUS_OF[error.code]);
  const cause = (error as { cause?: { code?: string } } | null)?.cause ?? (error as { code?: string } | null);
  if (cause?.code === "23505") return json({ error: "The organization or its host exists", code: "conflict" }, 409);
  return null;
}
