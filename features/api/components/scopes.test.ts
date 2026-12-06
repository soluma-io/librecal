import { describe, expect, it } from "vitest";
import { API_SCOPES, SCOPE_LABELS } from "@/lib/api/keys";
import { SOURCE } from "@/lib/i18n/messages";
import { SCOPE_KEYS, scopeLabel } from "./scopes";

describe("scope labels", () => {
  it("has an English message for every scope, equal to the label the API documents", () => {
    for (const scope of API_SCOPES) expect(SOURCE.en.settings.scopes[SCOPE_KEYS[scope]]).toBe(SCOPE_LABELS[scope]);
  });

  it("has a German message for every scope", () => {
    const german = (SOURCE.de.settings as { scopes: Record<string, string> }).scopes;
    for (const scope of API_SCOPES) expect(german[SCOPE_KEYS[scope]]).toBeTruthy();
  });

  it("shows a scope this build does not know as it is", () => {
    expect(scopeLabel(() => "never", "future:write")).toBe("future:write");
    expect(scopeLabel((key) => key, "profile:read")).toBe("profileRead");
  });
});
