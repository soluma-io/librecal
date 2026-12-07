import { z } from "zod";
import { buildOpenApi, type OpenApiFragment } from "@/lib/api/openapi";
import pkg from "@/package.json";
import { fragment as bookingEdits } from "./booking-edits";
import { fragment as bookings } from "./bookings";
import { fragment as eventTypes } from "./event-types";
import { fragment as me } from "./me";
import { fragment as meetings } from "./meetings";
import { fragment as schedules } from "./schedules";
import { fragment as slots } from "./slots";
import { fragment as teams } from "./teams";
import { fragment as routingForms } from "./routing-forms";

const OPENAPI_PATH = "/api/v1/openapi.json";

/** The document itself (API-008). It is served as is, without the `{ data, error, meta }` envelope. */
const openApi: OpenApiFragment = {
  tag: "OpenAPI",
  paths: {
    [OPENAPI_PATH]: {
      get: {
        summary: "Get the OpenAPI document",
        scope: null,
        public: true,
        response: z.object({}).loose(),
        errors: [],
      },
    },
  },
};

const FRAGMENTS: OpenApiFragment[] = [
  me,
  meetings,
  bookings,
  bookingEdits,
  slots,
  eventTypes,
  schedules,
  teams,
  routingForms,
  openApi,
];

type Operation = { responses: Record<string, { description: string; content?: unknown }> };

/** The whole public API as one OpenAPI 3.1 document, for the server at `serverUrl`. */
export function openApiDocument(serverUrl: string): object {
  const doc = buildOpenApi(FRAGMENTS, { version: pkg.version, serverUrl }) as {
    paths: Record<string, Record<string, Operation>>;
  };
  // The builder wraps every answer in the envelope; this route answers with the bare document.
  doc.paths[OPENAPI_PATH].get.responses["200"] = {
    description: "The OpenAPI 3.1 document",
    content: { "application/json": { schema: { type: "object", description: "An OpenAPI 3.1 document" } } },
  };
  return doc;
}
