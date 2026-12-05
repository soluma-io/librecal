import { openApiDocument } from "@/features/api/openapi";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/openapi.json (API-008): the OpenAPI 3.1 document of the public API, for this
 * instance's APP_URL. No key needed.
 */
export function GET() {
  return Response.json(openApiDocument(getEnv().APP_URL), { headers: { "cache-control": "public, max-age=300" } });
}
