import { z } from "zod";
import { getOwnerDb } from "@/db/client";
import { errorResponse, json, parseBody, refusePlatformRequest } from "@/features/platform/server/http";
import { listOrganizations, provisionOrganization } from "@/features/platform/server/organizations";
import { platformDeps } from "@/features/platform/server/runtime";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const limit = z.number().int().min(0).max(1_000_000).nullable().optional();

const createSchema = z
  .object({
    slug: z.string().min(2).max(63),
    name: z.string().min(1).max(200),
    firstAdminEmail: z.string().min(3).max(254),
    plan: z.string().max(100).nullable().optional(),
    offer: z.string().min(1).max(32).nullable().optional(),
    seatLimit: limit,
    smsDailyLimit: limit,
    customDomains: z.boolean().nullable().optional(),
    host: z.string().min(1).max(253).optional(),
  })
  .strict();

/** GET /api/platform/v1/organizations: every organization on the server (ADR-0023, Stage 5). */
export async function GET(request: Request) {
  const refused = refusePlatformRequest(request);
  if (refused) return refused;
  return json({ organizations: await listOrganizations(getOwnerDb(), getEnv().platform) });
}

/**
 * POST /api/platform/v1/organizations: creates an organization under an offer (default
 * PLATFORM_DEFAULT_OFFER) with its primary host (`{slug}.{the offer's base domain}` unless `host`
 * is given), sign-ups by invitation only, and an emailed invitation for its first administrator. 201 with the organization.
 */
export async function POST(request: Request) {
  const refused = refusePlatformRequest(request);
  if (refused) return refused;
  const body = await parseBody(request, createSchema);
  if (!body.ok) return body.response;
  try {
    const organization = await provisionOrganization(getOwnerDb(), body.data, platformDeps());
    logger.info("platform.organization_created", { organizationId: organization.id });
    return json(organization, 201);
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}
