import { openApiDocument } from "@/features/api/openapi";
import { organizationAppUrl } from "@/lib/tenant/origin";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/openapi.json (API-008): the OpenAPI 3.1 document of the public API, with the
 * organization's origin as its server (ADR-0023). No key needed.
 */
export async function GET() {
  return Response.json(openApiDocument(await organizationAppUrl()), { headers: { "cache-control": "public, max-age=300" } });
}
