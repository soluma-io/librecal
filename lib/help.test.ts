import { describe, expect, it } from "vitest";
import { userGuideUrl } from "./help";

const UPSTREAM = "https://github.com/soluma-io/librecal";

describe("userGuideUrl", () => {
  it("opens the user guide of the running release in the source repository", () => {
    expect(userGuideUrl("0.9.2", UPSTREAM)).toBe("https://github.com/soluma-io/librecal/blob/v0.9.2/docs/06-user-guide/README.md");
  });

  it("falls back to the main branch for a version that is not a release tag", () => {
    expect(userGuideUrl("0.10.0-dev", UPSTREAM)).toBe("https://github.com/soluma-io/librecal/blob/main/docs/06-user-guide/README.md");
    expect(userGuideUrl("", UPSTREAM)).toBe("https://github.com/soluma-io/librecal/blob/main/docs/06-user-guide/README.md");
  });

  it("follows a fork's SOURCE_URL", () => {
    expect(userGuideUrl("1.0.0", "https://github.com/acme/librecal/")).toBe("https://github.com/acme/librecal/blob/v1.0.0/docs/06-user-guide/README.md");
  });
});
