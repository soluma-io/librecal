import { describe, expect, it } from "vitest";
import { challengeName, checkChallenge, type TxtLookup } from "./dns";

const records = (byName: Record<string, string[][]>): TxtLookup => async (name) => {
  if (name in byName) return byName[name];
  throw Object.assign(new Error("queryTxt ENOTFOUND"), { code: "ENOTFOUND" });
};
const failing = (code: string): TxtLookup => async () => {
  throw Object.assign(new Error(`queryTxt ${code}`), { code });
};

describe("checkChallenge", () => {
  it("looks up _meetpad-challenge.{host}", () => {
    expect(challengeName("book.acme.example")).toBe("_meetpad-challenge.book.acme.example");
  });

  it("is ok when one record holds the token, chunks joined", async () => {
    const lookup = records({ "_meetpad-challenge.book.acme.example": [["other"], ["mp-12", "34"]] });
    expect(await checkChallenge(lookup, "book.acme.example", "mp-1234")).toBe("ok");
  });

  it("is a mismatch when records exist but none holds the token", async () => {
    const lookup = records({ "_meetpad-challenge.book.acme.example": [["mp-other"]] });
    expect(await checkChallenge(lookup, "book.acme.example", "mp-1234")).toBe("mismatch");
  });

  it("is missing for no such name, no TXT there, or an empty answer", async () => {
    expect(await checkChallenge(records({}), "book.acme.example", "mp-1234")).toBe("missing");
    expect(await checkChallenge(failing("ENODATA"), "book.acme.example", "mp-1234")).toBe("missing");
    expect(await checkChallenge(records({ "_meetpad-challenge.book.acme.example": [] }), "book.acme.example", "mp-1234")).toBe("missing");
  });

  it("is an error (never 'missing') when the lookup itself fails", async () => {
    for (const code of ["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", undefined]) {
      const lookup: TxtLookup = async () => {
        throw Object.assign(new Error("boom"), code ? { code } : {});
      };
      expect(await checkChallenge(lookup, "book.acme.example", "mp-1234")).toBe("error");
    }
  });
});
