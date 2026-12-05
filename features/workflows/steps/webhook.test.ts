import { describe, expect, it } from "vitest";
import { SIGNATURE_HEADER, verifySignature } from "@/features/webhooks/signature";
import { createCipher } from "@/lib/crypto/encryption";
import type { WorkflowRow, WorkflowStepRow } from "../server/service";
import type { StepDeps, StepSubject } from "./types";
import { runWebhookStep } from "./webhook";

const cipher = createCipher({ current: Buffer.alloc(32, 3).toString("base64") });
const NOW = Date.parse("2026-10-01T08:00:00Z");
const SECRET = "whsec_test";

const subject = {
  kind: "form",
  form: { id: "f1", name: "Contact", fields: [] },
  response: { id: "r1", answers: { plan: "pro" }, matchedRuleId: null, action: { kind: "message", message: "Thanks" }, createdAt: new Date(NOW) },
} as unknown as StepSubject;
const step = { id: "s1", workflowId: "w1", position: 1, kind: "webhook", config: { url: "https://hooks.example.com/in", sealedSecret: cipher.encrypt(SECRET, "s1") } } as WorkflowStepRow;
const run = { jobId: "job-1", workflow: { id: "w1", trigger: "form_submitted" } as WorkflowRow };

function deps(status: number) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: NonNullable<StepDeps["fetch"]> = async (url, init) => {
    calls.push({ url, init: init! });
    return new Response("", { status });
  };
  return { calls, deps: { cipher, fetch, now: () => NOW } as unknown as StepDeps };
}

describe("webhook step (NTF-011)", () => {
  it("posts a signed envelope the receiver can verify", async () => {
    const d = deps(200);
    expect(await runWebhookStep(step, subject, run, d.deps)).toEqual({ next: "now" });
    const [{ url, init }] = d.calls;
    expect(url).toBe("https://hooks.example.com/in");
    const body = String(init.body);
    const header = new Headers(init.headers).get(SIGNATURE_HEADER);
    expect(verifySignature({ secret: SECRET, body, header, nowSeconds: NOW / 1000 })).toBe(true);
    expect(JSON.parse(body)).toMatchObject({ version: 1, id: "job-1", trigger: "form_submitted", workflowId: "w1", payload: { form: { id: "f1" }, response: { id: "r1" } } });
  });

  it("throws on a non-2xx answer so the job retries", async () => {
    await expect(runWebhookStep(step, subject, run, deps(500).deps)).rejects.toThrow(/500/);
  });
});
