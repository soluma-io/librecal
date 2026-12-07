import { describe, expect, it } from "vitest";
import { SUBSCRIBABLE_TRIGGERS } from "../payload";
import { DEFAULT_TRIGGERS, GROUPS, rowsFromTriggers, TRIGGER_GROUPS, triggersFromRows } from "./filter-rows";

describe("trigger groups", () => {
  it("hold every subscribable trigger exactly once", () => {
    const all = GROUPS.flatMap((g) => [...TRIGGER_GROUPS[g]]);
    expect([...all].sort()).toEqual([...SUBSCRIBABLE_TRIGGERS].sort());
  });
});

describe("rowsFromTriggers", () => {
  it("gives one row per picked event", () => {
    expect(rowsFromTriggers(DEFAULT_TRIGGERS)).toEqual([
      { group: "booking", event: "BOOKING_CREATED" },
      { group: "booking", event: "BOOKING_CANCELLED" },
      { group: "booking", event: "BOOKING_RESCHEDULED" },
    ]);
  });
  it("folds a whole group into one All row", () => {
    expect(rowsFromTriggers(["MEETING_ENDED", "MEETING_STARTED", "OOO_CREATED"])).toEqual([
      { group: "meeting", event: "all" },
      { group: "outOfOffice", event: "OOO_CREATED" },
    ]);
  });
  it("leaves out what is not subscribable", () => {
    expect(rowsFromTriggers(["PING"])).toEqual([]);
  });
});

describe("triggersFromRows", () => {
  it("expands All and keeps each trigger once, in order", () => {
    expect(
      triggersFromRows([
        { group: "meeting", event: "all" },
        { group: "booking", event: "BOOKING_CREATED" },
        { group: "meeting", event: "MEETING_ENDED" },
      ]),
    ).toEqual(["BOOKING_CREATED", "MEETING_ENDED", "MEETING_STARTED"]);
  });
  it("ignores an event put in another group", () => {
    expect(triggersFromRows([{ group: "meeting", event: "BOOKING_CREATED" }])).toEqual([]);
  });
  it("round-trips", () => {
    for (const triggers of [DEFAULT_TRIGGERS, SUBSCRIBABLE_TRIGGERS, ["FORM_SUBMITTED", "LOCATION_UPDATED"]]) {
      expect(triggersFromRows(rowsFromTriggers(triggers))).toEqual(
        SUBSCRIBABLE_TRIGGERS.filter((t) => triggers.includes(t)),
      );
    }
  });
});
