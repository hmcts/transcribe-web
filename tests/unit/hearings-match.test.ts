import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dayCountLabel,
  declinedKey,
  isDeclined,
  type MatchCandidate,
  markDeclined,
  matchDateRange,
  matchSuggestions,
} from "@/lib/hearings/match";

// DIAAT-560c, D5: the smart match is a pure function of the reference typed
// and the list it is given. It never fetches, so it cannot reach another
// user's or another jurisdiction's hearings: the list is scoped by the API.

const hearing = (
  id: string,
  caseReference: string,
  extra: Partial<MatchCandidate["row"]> = {},
  updatedAt: string | null = null
): MatchCandidate => ({
  row: { id, caseReference, ...extra },
  updatedAt,
});

describe("matchSuggestions", () => {
  it("matches the same reference however it is written (D5)", () => {
    const list = [hearing("a", "PA/01234/2026"), hearing("b", "PA/99999/2026")];
    for (const typed of [
      "pa_01234_2026",
      " PA 01234 2026 ",
      "pa-01234-2026",
      "PA/01234/2026",
      "Ｐａ/01234/2026",
    ]) {
      expect(matchSuggestions(typed, list).map((m) => m.id)).toEqual(["a"]);
    }
  });

  it("does not match a different reference, a part of one, or nothing typed", () => {
    const list = [hearing("a", "PA/01234/2026")];
    expect(matchSuggestions("PA/01234", list)).toEqual([]);
    expect(matchSuggestions("PA/01234/2027", list)).toEqual([]);
    expect(matchSuggestions("", list)).toEqual([]);
    expect(matchSuggestions("   //  ", [hearing("z", "..")])).toEqual([]);
  });

  it("returns none for an empty list", () => {
    expect(matchSuggestions("PA/01234/2026", [])).toEqual([]);
  });

  it("returns one match with its day count and dates", () => {
    const [match] = matchSuggestions("pa/01234/2026", [
      hearing("a", "PA/01234/2026", {
        days: [{ hearingDate: "2026-12-07" }, { hearingDate: "2026-12-05" }],
      }),
    ]);
    expect(match).toMatchObject({
      id: "a",
      reference: "PA/01234/2026",
      dayCount: 2,
      firstDate: "2026-12-05",
      lastDate: "2026-12-07",
    });
    expect(matchDateRange(match)).toBe("5 to 7 Dec 2026");
  });

  it("counts a hearing with no days list as one day", () => {
    const [match] = matchSuggestions("x1", [
      hearing("a", "X-1", { hearingDate: "2026-12-05" }),
    ]);
    expect(match.dayCount).toBe(1);
    expect(matchDateRange(match)).toBe("5 Dec 2026");
  });

  it("has no date range when no day has a date", () => {
    const [match] = matchSuggestions("x1", [hearing("a", "X-1")]);
    expect(match.firstDate).toBeNull();
    expect(matchDateRange(match)).toBeNull();
  });

  it("returns several, most recently updated first, those without a time last", () => {
    const matches = matchSuggestions("x1", [
      hearing("old", "X1", {}, "2026-01-01T10:00:00Z"),
      hearing("none", "X 1"),
      hearing("new", "x-1", {}, "2026-03-01T10:00:00Z"),
    ]);
    expect(matches.map((m) => m.id)).toEqual(["new", "old", "none"]);
  });

  it("is pure: it searches only the list it is passed and does not change it", () => {
    const list = Object.freeze([
      hearing("mine", "PA/01234/2026"),
    ]) as readonly MatchCandidate[];
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      expect(matchSuggestions("PA/01234/2026", list)).toHaveLength(1);
      // Another user's or jurisdiction's hearing is not in the list, so it is never offered.
      expect(matchSuggestions("PA/55555/2026", list)).toEqual([]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("dayCountLabel", () => {
  it("says day or days", () => {
    expect(dayCountLabel(1)).toBe("1 day");
    expect(dayCountLabel(3)).toBe("3 days");
  });
});

describe("declining, remembered for that file", () => {
  const file = (name = "day2.mp3", lastModified = 1000, size = 5) =>
    new File(["x".repeat(size)], name, { lastModified });

  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("keys on name, size and last-modified time, stable for the same file", () => {
    expect(declinedKey(file())).toBe("bn:match-declined:day2.mp3:5:1000");
    expect(declinedKey(file())).toBe(declinedKey(file()));
    expect(declinedKey(file("day3.mp3"))).not.toBe(declinedKey(file()));
    expect(declinedKey(file("day2.mp3", 2000))).not.toBe(declinedKey(file()));
    expect(declinedKey(file("day2.mp3", 1000, 6))).not.toBe(
      declinedKey(file())
    );
  });

  it("stores the normalised reference and recognises the same file and reference", () => {
    expect(isDeclined(file(), "PA/01234/2026")).toBe(false);
    markDeclined(file(), "PA/01234/2026");
    expect(sessionStorage.getItem(declinedKey(file()))).toBe("pa012342026");
    expect(isDeclined(file(), "pa_01234_2026")).toBe(true);
  });

  it("asks again for a different reference or a different file", () => {
    markDeclined(file(), "PA/01234/2026");
    expect(isDeclined(file(), "PA/55555/2026")).toBe(false);
    expect(isDeclined(file("other.mp3"), "PA/01234/2026")).toBe(false);
  });

  it("never throws without storage: nothing is remembered", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => markDeclined(file(), "PA/01234/2026")).not.toThrow();
    expect(isDeclined(file(), "PA/01234/2026")).toBe(false);
  });

  it("remembers nothing for an empty reference", () => {
    markDeclined(file(), "  ");
    expect(sessionStorage.getItem(declinedKey(file()))).toBeNull();
    expect(isDeclined(file(), "")).toBe(false);
  });
});
