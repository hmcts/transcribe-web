import { describe, expect, it } from "vitest";
import {
  OPEN_HEARINGS_LIMIT,
  openHearingHref,
  openHearings,
  viewAllHref,
} from "@/lib/hearings/today";
import type { HearingListItem } from "@/lib/hearings/types";

function item(
  key: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  const [source, id] = key.split(":") as [HearingListItem["source"], string];
  return {
    key,
    source,
    id,
    reference: key,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: "2026-12-01T10:00:00Z",
    recording: { state: "none" },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "sheet" },
    can: { rename: false, download: false, markIssued: false, delete: false },
    ...over,
  };
}

describe("openHearings", () => {
  it("leaves out Issued, whatever its date", () => {
    const out = openHearings([
      item("dictation:a", {
        status: "issued",
        updatedAt: "2026-12-16T10:00:00Z",
      }),
      item("dictation:b"),
    ]);
    expect(out.map((i) => i.key)).toEqual(["dictation:b"]);
  });

  it("keeps Needs attention and Transcribing (they are open)", () => {
    const out = openHearings([
      item("recording:a", { status: "attention" }),
      item("recording:b", { status: "transcribing" }),
    ]);
    expect(out).toHaveLength(2);
  });

  it("puts the most recently updated first and takes five", () => {
    const items = Array.from({ length: 7 }, (_, n) =>
      item(`recording:r${n}`, { updatedAt: `2026-12-0${n + 1}T10:00:00Z` })
    );
    const out = openHearings(items);
    expect(OPEN_HEARINGS_LIMIT).toBe(5);
    expect(out.map((i) => i.id)).toEqual(["r6", "r5", "r4", "r3", "r2"]);
  });

  it("falls back to the hearing date when there is no update time, and puts the unknown last", () => {
    const out = openHearings([
      item("dictation:none", { updatedAt: null, date: null }),
      item("dictation:dated", { updatedAt: null, date: "2026-12-10" }),
      item("dictation:updated", { updatedAt: "2026-12-12T09:00:00Z" }),
    ]);
    expect(out.map((i) => i.id)).toEqual(["updated", "dated", "none"]);
  });

  it("is stable when two were updated together, and does not change its input", () => {
    const items = [
      item("recording:b", { updatedAt: "2026-12-05T10:00:00Z" }),
      item("recording:a", { updatedAt: "2026-12-05T10:00:00Z" }),
    ];
    const before = items.map((i) => i.key);
    expect(openHearings(items).map((i) => i.key)).toEqual([
      "recording:a",
      "recording:b",
    ]);
    expect(items.map((i) => i.key)).toEqual(before);
  });
});

describe("links before the new list ships", () => {
  it("View all goes to /hearings when that list is on, else to the live list the user has", () => {
    expect(viewAllHref({ hearingsListLive: true, dictationListed: true })).toBe(
      "/hearings"
    );
    expect(
      viewAllHref({ hearingsListLive: false, dictationListed: true })
    ).toBe("/decisions");
    expect(
      viewAllHref({ hearingsListLive: false, dictationListed: false })
    ).toBe("/recording");
  });

  it("a recording opens its hearing; a dictation opens the list it is on", () => {
    const off = { hearingsListLive: false, dictationListed: true };
    const on = { hearingsListLive: true, dictationListed: true };
    expect(openHearingHref({ source: "recording", id: "h1" }, off)).toBe(
      "/recording/jobs/h1"
    );
    expect(
      openHearingHref(
        { source: "recording", id: "h1" },
        { ...off, workspaceOn: true }
      )
    ).toBe("/hearing/h1/transcript");
    expect(
      openHearingHref(
        { source: "dictation", id: "t1" },
        { ...on, workspaceOn: true }
      )
    ).toBe("/hearings?type=dictation");
    expect(openHearingHref({ source: "dictation", id: "t1" }, off)).toBe(
      "/decisions"
    );
    expect(openHearingHref({ source: "dictation", id: "t1" }, on)).toBe(
      "/hearings?type=dictation"
    );
  });
});
