import { describe, expect, it } from "vitest";
import { userGuideUrl } from "./help";

describe("userGuideUrl", () => {
  it("opens the user guide of the running release on GitHub", () => {
    expect(userGuideUrl("0.9.2")).toBe("https://github.com/soluma-io/librecal/blob/v0.9.2/docs/06-user-guide/README.md");
  });

  it("falls back to the main branch for a version that is not a release tag", () => {
    expect(userGuideUrl("0.10.0-dev")).toBe("https://github.com/soluma-io/librecal/blob/main/docs/06-user-guide/README.md");
    expect(userGuideUrl("")).toBe("https://github.com/soluma-io/librecal/blob/main/docs/06-user-guide/README.md");
  });
});
