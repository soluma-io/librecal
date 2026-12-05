import { expect, it } from "vitest";
import { icuArguments } from "./icu";

it.each([
  ["Hi {name}", ["name"]],
  ["{count, plural, one {# item} other {{count} items in {folder}}}", ["count", "folder"]],
  ["{role, select, owner {Owner} other {Member}}", ["role"]],
  ["Read the <link>guide</link>", ["link"]],
  ["Use '{braces}' literally", []],
  ["No args", []],
])("%s", (message, want) => expect(icuArguments(message)).toEqual(want));
