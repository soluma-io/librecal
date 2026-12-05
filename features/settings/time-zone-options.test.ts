import { describe, expect, it } from "vitest";
import { timeZoneOptions } from "@/components/ui/combobox";

describe("timeZoneOptions", () => {
  it("keeps a saved alias the runtime no longer lists", () => {
    const options = timeZoneOptions(["Asia/Kolkata", "Europe/Berlin"], "Asia/Calcutta");
    expect(options[0]).toEqual({ value: "Asia/Calcutta", label: "Asia/Calcutta" });
    expect(options).toHaveLength(3);
  });

  it("adds nothing when the saved zone is listed or empty", () => {
    expect(timeZoneOptions(["Europe/Berlin"], "Europe/Berlin")).toHaveLength(1);
    expect(timeZoneOptions(["Europe/Berlin"], null)).toHaveLength(1);
    expect(timeZoneOptions(["America/New_York"])[0].label).toBe("America/New York");
  });
});
