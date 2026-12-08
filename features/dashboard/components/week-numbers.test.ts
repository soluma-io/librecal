import { describe, expect, it } from "vitest";
import { weekNumbers } from "./week-numbers";

describe("weekNumbers", () => {
  it("says nothing for an account with no bookings and no past meetings", () => {
    expect(weekNumbers({ count: 0, previous: 0, byEventType: {} }, { count: 0, of: 0 })).toEqual([]);
  });

  it("gives this week's count against last week's, then the no-shows once there are past meetings", () => {
    expect(weekNumbers({ count: 12, previous: 8, byEventType: {} }, { count: 2, of: 30 })).toEqual([
      { key: "bookings", values: { count: 12 } },
      { key: "more", values: { count: 4 } },
      { key: "noShows", values: { count: 2 } },
    ]);
    expect(weekNumbers({ count: 1, previous: 3, byEventType: {} }, { count: 0, of: 0 })).toEqual([
      { key: "bookings", values: { count: 1 } },
      { key: "fewer", values: { count: 2 } },
    ]);
    expect(weekNumbers({ count: 0, previous: 0, byEventType: {} }, { count: 0, of: 4 })).toEqual([
      { key: "bookings", values: { count: 0 } },
      { key: "same" },
      { key: "noShows", values: { count: 0 } },
    ]);
  });
});
