import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-554, DIAAT-560c, D5: the match suggestions endpoint (a POST that changes nothing, the
// reference in the body) and the confirm call. The
// confirm call is a PUT sent from a click, once, and there is no unlink.

vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import { suggestionToMatch } from "@/lib/hearings/match";
import {
  confirmDictationLink,
  fetchMatchSuggestions,
  parseSuggestions,
} from "@/lib/hearings/match-api";
import { HearingRecordsError } from "@/lib/hearings/records-api";

const mockFetch = vi.fn();
beforeEach(() => {
  global.fetch = mockFetch;
});
afterEach(() => mockFetch.mockReset());

function reply(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: vi.fn().mockReturnValue(null) },
    json: vi.fn().mockResolvedValue(body),
  };
}

const SUGGESTION = {
  hearing_id: "h-1",
  case_reference: "PA/01234/2026",
  day_count: 2,
  day_dates: ["2026-12-03", "2026-12-01"],
  recording_state: "completed",
  has_dictation: false,
  created_at: "2026-12-05T10:00:00Z",
};

describe("suggestionToMatch", () => {
  it("maps the endpoint's fields, with the date range from day_dates in any order", () => {
    expect(suggestionToMatch(SUGGESTION)).toEqual({
      id: "h-1",
      reference: "PA/01234/2026",
      dayCount: 2,
      firstDate: "2026-12-01",
      lastDate: "2026-12-03",
      updatedAt: "2026-12-05T10:00:00Z",
      hasDictation: false,
    });
  });

  it("has no dates for a hearing with no recording day", () => {
    const match = suggestionToMatch({
      ...SUGGESTION,
      day_count: 0,
      day_dates: [],
      has_dictation: true,
    });
    expect(match.dayCount).toBe(0);
    expect(match.firstDate).toBeNull();
    expect(match.lastDate).toBeNull();
    expect(match.hasDictation).toBe(true);
  });
});

describe("parseSuggestions", () => {
  it("keeps the endpoint's order and drops an entry that lacks what the card needs", () => {
    const matches = parseSuggestions([
      { ...SUGGESTION, hearing_id: "first" },
      { hearing_id: "broken" },
      { ...SUGGESTION, hearing_id: "bad-count", day_count: -1 },
      { ...SUGGESTION, hearing_id: "second", created_at: null },
    ]);
    expect(matches.map((m) => m.id)).toEqual(["first", "second"]);
    expect(matches[1].updatedAt).toBeNull();
  });

  it("refuses an answer that is not a list", () => {
    expect(() => parseSuggestions({ hearings: [] })).toThrow(
      HearingRecordsError
    );
  });
});

describe("fetchMatchSuggestions", () => {
  it("POSTs /hearing-records/matches with the reference in an octet-stream JSON body, never in the URL", async () => {
    mockFetch.mockResolvedValueOnce(reply([SUGGESTION]));
    const matches = await fetchMatchSuggestions("  PA/01234/2026 ");

    expect(matches.map((m) => m.id)).toEqual(["h-1"]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/hearing-records\/matches$/);
    expect(String(url)).not.toMatch(/PA|case_reference|\?/);
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Content-Type")).toBe(
      "application/octet-stream"
    );
    expect(JSON.parse(init.body)).toEqual({ case_reference: "PA/01234/2026" });
  });

  it("puts exclude_hearing in the body when asked", async () => {
    mockFetch.mockResolvedValueOnce(reply([]));
    await fetchMatchSuggestions("AB 1", { excludeHearing: "h-9" });
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).not.toMatch(/\?|h-9/);
    expect(JSON.parse(init.body)).toEqual({
      case_reference: "AB 1",
      exclude_hearing: "h-9",
    });
  });

  it("sends at most 1000 characters of the reference", async () => {
    mockFetch.mockResolvedValueOnce(reply([]));
    await fetchMatchSuggestions("x".repeat(1500));
    expect(
      JSON.parse(mockFetch.mock.calls[0][1].body).case_reference
    ).toHaveLength(1000);
  });

  it("makes no request for an empty reference", async () => {
    expect(await fetchMatchSuggestions("   ")).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    [403, "forbidden"],
    [404, "hearing_records_off"],
  ])("throws a HearingRecordsError with the status on %i", async (status, code) => {
    mockFetch.mockResolvedValueOnce(reply({ detail: { code } }, status));
    const failure = await fetchMatchSuggestions("AB/1").catch((e) => e);
    expect(failure).toBeInstanceOf(HearingRecordsError);
    expect(failure.status).toBe(status);
    expect(failure.code).toBe(code);
  });
});

describe("confirmDictationLink", () => {
  it("PUTs the link once, with no body", async () => {
    mockFetch.mockResolvedValueOnce(
      reply({ hearing_id: "h-1", transcription_id: "t 1" })
    );
    const link = await confirmDictationLink("h-1", "t 1");

    expect(link).toEqual({ hearing_id: "h-1", transcription_id: "t 1" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(
      /\/api\/hearing-records\/h-1\/dictations\/t%201$/
    );
    expect(init.method).toBe("PUT");
    expect(init.body).toBeUndefined();
  });

  it("reports a dictation already linked elsewhere as already_linked, never moving it", async () => {
    mockFetch.mockResolvedValueOnce(
      reply(
        {
          detail: {
            code: "already_linked",
            message: "Linked",
            hearing_id: "h-2",
          },
        },
        409
      )
    );
    const failure = await confirmDictationLink("h-1", "t-1").catch((e) => e);
    expect(failure).toBeInstanceOf(HearingRecordsError);
    expect(failure.status).toBe(409);
    expect(failure.code).toBe("already_linked");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
