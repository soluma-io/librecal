import { describe, expect, it } from "vitest";
import en from "@/messages/en/audit.json";
import { expectNamespaceComplete } from "@/lib/i18n/testing";
import { AUDIT_ACTIONS, AUDIT_CATEGORIES } from "./actions";
import { ACTION_LABEL_KEYS, CATEGORY_LABEL_KEYS } from "./labels";

describe("audit messages (ADM-010)", () => {
  it("audit is complete in en and de", () => expectNamespaceComplete("audit"));

  it("labels every action and every category", () => {
    for (const action of AUDIT_ACTIONS) expect(en.log.actions, action).toHaveProperty(ACTION_LABEL_KEYS[action]);
    for (const category of AUDIT_CATEGORIES) expect(en.log.categories, category).toHaveProperty(CATEGORY_LABEL_KEYS[category]);
  });
});
