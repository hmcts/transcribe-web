import { describe, expect, it } from "vitest";
import type { Permission } from "@/lib/access/types";
import type { HearingIndexItem } from "@/lib/hearings/use-hearing-index";
import {
  filterActions,
  hearingDetail,
  MAX_HEARING_RESULTS,
  matchHearings,
  paletteActionsFor,
  resultsAnnouncement,
  shortcutHint,
  usableHearings,
} from "@/lib/shell/palette-actions";

// DIAAT-550c: the palette's rules without a screen: which actions a person is offered and
// where each goes, how results are filtered and counted.

const input = (
  over: Partial<Parameters<typeof paletteActionsFor>[0]> & {
    permissions?: Permission[];
    flags?: string[];
  } = {}
) => {
  const permissions = new Set<Permission>(
    over.permissions ?? ["dictation.use", "recording.own"]
  );
  const flags = new Set(over.flags ?? []);
  return {
    can: (permission: Permission) => permissions.has(permission),
    dictationEnabled: over.dictationEnabled ?? true,
    hasHearingRecordings: over.hasHearingRecordings ?? true,
    flag: (name: string) => flags.has(name),
  };
};

const ids = (args: Parameters<typeof input>[0] = {}) =>
  paletteActionsFor(input(args)).map((a) => a.id);

const item = (id: string, over: Partial<HearingIndexItem> = {}) =>
  ({
    id,
    reference: `REF ${id}`,
    title: null,
    type: "Bail",
    status: "draft",
    href: `/recording/jobs/${id}`,
    ...over,
  }) as HearingIndexItem;

describe("paletteActionsFor", () => {
  it("offers the live destinations with every redesign flag off", () => {
    const actions = paletteActionsFor(input());
    expect(actions.map((a) => [a.label, a.href])).toEqual([
      ["Dictate now", "/record?mode=mic"],
      ["Upload a recording", "/recording"],
      ["All hearings", "/decisions"],
      ["Help", "/help"],
    ]);
  });

  it("resolves each destination through the flags", () => {
    const actions = paletteActionsFor(
      input({
        flags: [
          "redesign_new_hearing",
          "hearing_records",
          "hearing_workspace",
          "redesign_add_recording",
          "redesign_hearings",
        ],
      })
    );
    expect(actions.map((a) => [a.label, a.href])).toEqual([
      ["Start a new hearing", "/hearings/new"],
      ["Dictate now", "/hearing/current/notes"],
      ["Upload a recording", "/hearings/add-recording"],
      ["All hearings", "/hearings"],
      ["Help", "/help"],
    ]);
  });

  it.each([
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ])("offers no new hearing with only %s missing", (missing) => {
    const flags = [
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ].filter((name) => name !== missing);
    expect(ids({ flags })).not.toContain("new-hearing");
    expect(ids({ flags })).toContain("dictate");
    expect(ids({ flags })).toContain("upload");
  });

  it("hides Dictate now when dictation is off or the permission is missing", () => {
    expect(ids({ dictationEnabled: false })).not.toContain("dictate");
    expect(ids({ permissions: ["recording.own"] })).not.toContain("dictate");
  });

  it("shows Upload a recording only with recording.own in a jurisdiction that uses recordings", () => {
    expect(ids({ hasHearingRecordings: false })).not.toContain("upload");
    expect(ids({ permissions: ["dictation.use"] })).not.toContain("upload");
  });

  it("points All hearings at the first legacy list, and hides it when there is none", () => {
    expect(
      paletteActionsFor(input({ permissions: ["recording.own"] })).find(
        (a) => a.id === "all-hearings"
      )?.href
    ).toBe("/recording");
    expect(
      ids({ permissions: ["dictation.use"], hasHearingRecordings: false })
    ).toContain("all-hearings");
    expect(
      ids({
        permissions: ["dictation.use"],
        dictationEnabled: false,
      })
    ).not.toContain("all-hearings");
  });

  it("does not make Manage the list of hearings for someone who also administers", () => {
    const actions = paletteActionsFor(
      input({
        permissions: ["admin.access", "recording.own"],
        dictationEnabled: false,
        hasHearingRecordings: false,
      })
    );
    expect(actions.map((a) => a.id)).toEqual(["help"]);
  });

  it("always offers Help", () => {
    expect(ids({ permissions: [] })).toEqual(["help"]);
  });
});

describe("filterActions", () => {
  const actions = paletteActionsFor(input());
  it("matches the label, ignoring case and surrounding spaces", () => {
    expect(filterActions(actions, "  UPLOAD ").map((a) => a.id)).toEqual([
      "upload",
    ]);
    expect(filterActions(actions, "hearings").map((a) => a.id)).toEqual([
      "all-hearings",
    ]);
  });
  it("returns everything for an empty query", () => {
    expect(filterActions(actions, "")).toHaveLength(actions.length);
  });
});

describe("matchHearings", () => {
  const items = [
    item("a", { reference: "EA/1", title: "Rivera v Home Office" }),
    item("b", { reference: "HU/2" }),
  ];
  it("matches the reference, ignoring case", () => {
    expect(matchHearings(items, "hu/").map((i) => i.id)).toEqual(["b"]);
  });
  it("matches the title only when party names are shown", () => {
    expect(matchHearings(items, "rivera", true).map((i) => i.id)).toEqual([
      "a",
    ]);
    expect(matchHearings(items, "rivera", false)).toEqual([]);
  });
  it("never matches or shows the type text, only the reference and title", () => {
    expect(matchHearings(items, "bail")).toEqual([]);
  });
  it("caps the list at six", () => {
    const many = Array.from({ length: 10 }, (_, i) => item(String(i)));
    expect(matchHearings(many, "")).toHaveLength(MAX_HEARING_RESULTS);
  });
  it("leaves out a hearing with no address of its own", () => {
    const list = [
      item("d", { href: "/hearings?type=dictation" }),
      item("e", { href: "" }),
      item("f"),
    ];
    expect(usableHearings(list).map((i) => i.id)).toEqual(["f"]);
  });
});

describe("hearingDetail", () => {
  it("is the title when party names are shown and there is one, else the type", () => {
    expect(hearingDetail(item("a", { title: "T" }), true)).toBe("T");
    expect(hearingDetail(item("a", { title: "T" }), false)).toBe("Bail");
    expect(hearingDetail(item("a"), true)).toBe("Bail");
  });
});

describe("resultsAnnouncement and shortcutHint", () => {
  it("words the count", () => {
    expect(resultsAnnouncement(0)).toBe("No results");
    expect(resultsAnnouncement(1)).toBe("1 result");
    expect(resultsAnnouncement(7)).toBe("7 results");
  });
  it("says Command on Apple platforms and Ctrl elsewhere", () => {
    expect(shortcutHint("MacIntel")).toBe("⌘K");
    expect(shortcutHint("iPhone")).toBe("⌘K");
    expect(shortcutHint("macOS")).toBe("⌘K");
    expect(shortcutHint("Win32")).toBe("Ctrl K");
    expect(shortcutHint("Linux x86_64")).toBe("Ctrl K");
    expect(shortcutHint(undefined)).toBe("Ctrl K");
  });
});
