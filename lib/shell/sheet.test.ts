import { describe, expect, it } from "vitest";
import { hrefWith, pickSheetRow, SHEET_NONE } from "./sheet";

const rows = [{ uid: "a" }, { uid: "b" }];
describe("pickSheetRow", () => {
  it("opens the first row by default (bookings at wide only)", () => expect(pickSheetRow(rows, undefined)).toEqual({ row: rows[0], explicit: false }));
  it("opens the asked row", () => expect(pickSheetRow(rows, "b")).toEqual({ row: rows[1], explicit: true }));
  it("stays closed after a close", () => expect(pickSheetRow(rows, SHEET_NONE)).toEqual({ row: null, explicit: true }));
  it("stays closed for a row not in the list", () => expect(pickSheetRow(rows, "zzz")).toEqual({ row: null, explicit: true }));
  it("stays closed on an empty list", () => expect(pickSheetRow([], undefined)).toEqual({ row: null, explicit: false }));
});
describe("hrefWith", () => {
  it("sets, replaces and removes parameters, keeping the rest", () => {
    expect(hrefWith("/bookings", { tab: "past", booking: "a" }, { booking: "b" })).toBe("/bookings?tab=past&booking=b");
    expect(hrefWith("/bookings", { tab: "past", booking: "a" }, { booking: null })).toBe("/bookings?tab=past");
    expect(hrefWith("/bookings", {}, {})).toBe("/bookings");
  });
});
