import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { fragment, workflowResponse } from "./routing-forms";

describe("routing forms and workflows OpenAPI fragment", () => {
  it("builds into a valid document with every route", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths)).toEqual(["/api/v1/routing-forms", "/api/v1/routing-forms/{id}", "/api/v1/routing-forms/{id}/responses", "/api/v1/workflows"]);
  });

  it("never describes a webhook step's secret", () => {
    expect(JSON.stringify(workflowResponse.shape)).not.toContain("sealedSecret");
  });
});
