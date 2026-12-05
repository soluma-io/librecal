import { z } from "zod";

/** Member attributes (TEAM-022): input shapes shared by the actions, the service and routing. */

const SLUG = /^[a-z][a-z0-9_]{0,39}$/;

export const attributeInputSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    slug: z.string().regex(SLUG),
    type: z.enum(["text", "number", "single_select", "multi_select"]),
    // `|` and `*` are reserved by the CSV cell format.
    options: z
      .array(z.object({ id: z.string().max(64).optional(), value: z.string().trim().min(1).max(100).regex(/^[^|*]+$/) }))
      .max(100)
      .default([]),
  })
  .superRefine((input, ctx) => {
    const select = input.type === "single_select" || input.type === "multi_select";
    if (select && input.options.length === 0) ctx.addIssue({ code: "custom", path: ["options"], message: "Add at least one option." });
    if (!select && input.options.length > 0) ctx.addIssue({ code: "custom", path: ["options"], message: "Only select attributes have options." });
    const seen = new Set<string>();
    input.options.forEach((o, i) => {
      const key = o.value.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["options", i, "value"], message: "Options must be unique." });
      seen.add(key);
    });
  });
export type AttributeInput = z.output<typeof attributeInputSchema>;

export const memberValuesSchema = z
  .array(
    z.object({
      attributeId: z.string().min(1).max(64),
      optionId: z.string().max(64).nullable(),
      value: z.string().trim().max(200).nullable(),
      weight: z.number().int().min(1).max(1000).nullable().default(null),
    }),
  )
  .max(200);
export type MemberValues = z.output<typeof memberValuesSchema>;

const conditionSchema = z.object({
  attributeId: z.string().min(1).max(64),
  operator: z.enum(["in", "not_in", "equals", "not_equals", "contains", "gt", "lt"]),
  value: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("options"), optionIds: z.array(z.string().min(1).max(64)).min(1).max(50) }),
    z.object({ kind: z.literal("text"), value: z.string().max(200) }),
    z.object({ kind: z.literal("field"), fieldKey: z.string().regex(SLUG) }),
  ]),
});

export const attributeFilterSchema = z.object({
  match: z.enum(["all", "any"]),
  conditions: z.array(conditionSchema).min(1).max(10),
});
