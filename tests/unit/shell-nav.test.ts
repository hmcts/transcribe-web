import { describe, expect, it } from "vitest";
import { accessValueFor } from "@/lib/access/permissions";
import type { MeResponse } from "@/lib/access/types";
import { PAGE_ROUTES, pageRouteOf } from "@/lib/page-routes";
import { homeFor, type NavItem, navItemsFor } from "@/lib/shell/nav";
import { ME } from "../access-helpers";

// DIAAT-550b: the navigation model, from permissions and flags only.

const FLAGS = [
  "redesign_today",
  "redesign_hearings",
  "redesign_manage",
] as const;
const ALL_ON = [...FLAGS];

interface Options {
  flags?: readonly string[];
  dictationEnabled?: boolean;
  hasHearingRecordings?: boolean;
  recordingsLabel?: string;
}

function items(persona: MeResponse, options: Options = {}): NavItem[] {
  const { can } = accessValueFor(persona);
  const flags = options.flags ?? [];
  return navItemsFor({
    can,
    dictationEnabled: options.dictationEnabled ?? true,
    hasHearingRecordings: options.hasHearingRecordings ?? true,
    recordingsLabel: options.recordingsLabel ?? "Hearing recordings",
    flag: (name) => flags.includes(name),
  });
}

const summary = (list: NavItem[]) =>
  list.map(({ id, label, href }) => [id, label, href]);

const JUDGE_PERSONAS: [string, MeResponse][] = [
  ["a judge", ME.judge],
  [
    "a judge who is also an administrator elsewhere (as judge)",
    ME.multiAsJudge,
  ],
  ["a user of many jurisdictions", ME.manyJurisdictions],
  ["a system administrator acting as judge", ME.sysadminMultiAsJudge],
];

const ADMIN_PERSONAS: [string, MeResponse][] = [
  ["a legal text manager", ME.legalTextManager],
  ["a jurisdiction administrator", ME.jurisdictionAdministrator],
  ["a super administrator", ME.jurisdictionSuperAdministrator],
  ["a system administrator", ME.sysadminOnly],
  ["a user acting as administrator", ME.multiAsAdministrator],
];

const NEITHER: [string, MeResponse][] = [
  ["a user with no access", ME.noAccess],
  ["a user yet to choose", ME.choose],
];

describe("every flag off: the live header's items", () => {
  it("shows a judge Decisions and Hearing recordings, in that order", () => {
    expect(summary(items(ME.judge))).toEqual([
      ["decisions", "Decisions", "/decisions"],
      ["recordings", "Hearing recordings", "/recording"],
    ]);
  });

  it("uses the jurisdiction's word for recordings", () => {
    expect(items(ME.judge, { recordingsLabel: "Hearing files" })[1].label).toBe(
      "Hearing files"
    );
  });

  it("shows an administrator Manage at /admin", () => {
    expect(summary(items(ME.jurisdictionAdministrator))).toEqual([
      ["manage", "Manage", "/admin"],
    ]);
  });

  it("hides Decisions while dictation is off, and recordings where the jurisdiction has none", () => {
    expect(
      items(ME.judge, { dictationEnabled: false }).map((i) => i.id)
    ).toEqual(["recordings"]);
    expect(
      items(ME.judge, { hasHearingRecordings: false }).map((i) => i.id)
    ).toEqual(["decisions"]);
  });

  it("shows nothing to someone with no access", () => {
    for (const [, persona] of NEITHER) expect(items(persona)).toEqual([]);
  });

  // The conditions of components/layout/header.tsx, written out again.
  const ALL: [string, MeResponse][] = [
    ...JUDGE_PERSONAS,
    ...ADMIN_PERSONAS,
    ...NEITHER,
  ];
  const combos = [true, false].flatMap((dictationEnabled) =>
    [true, false].map((hasHearingRecordings) => ({
      dictationEnabled,
      hasHearingRecordings,
    }))
  );

  it.each(ALL)("matches the live header's conditions for %s", (_n, persona) => {
    const { can } = accessValueFor(persona);
    for (const options of combos) {
      const expected: string[] = [];
      if (can("admin.access")) expected.push("manage");
      if (options.dictationEnabled && can("dictation.use"))
        expected.push("decisions");
      if (can("recording.own") && options.hasHearingRecordings)
        expected.push("recordings");
      // The live header lists Admin first; the model puts Manage last (S-0.6),
      // so this compares as sets; the order is checked in "legacy order" below.
      expect(
        items(persona, options)
          .map((i) => i.id)
          .sort()
      ).toEqual(expected.sort());
    }
  });
});

describe("legacy order", () => {
  it("puts Decisions, recordings, then Manage", () => {
    const { can } = accessValueFor(ME.judge);
    const list = navItemsFor({
      can: (p) => can(p) || p === "admin.access",
      dictationEnabled: true,
      hasHearingRecordings: true,
      recordingsLabel: "Hearing recordings",
      flag: () => false,
    });
    expect(list.map((i) => i.id)).toEqual([
      "decisions",
      "recordings",
      "manage",
    ]);
  });
});

describe("every flag on: Today, Hearings, Manage", () => {
  it.each(JUDGE_PERSONAS)("shows %s Today and Hearings", (_n, persona) => {
    const list = items(persona, { flags: ALL_ON });
    expect(summary(list).slice(0, 2)).toEqual([
      ["today", "Today", "/today"],
      ["hearings", "Hearings", "/hearings"],
    ]);
  });

  it("does not show a judge the legacy items, or Manage", () => {
    const ids = items(ME.judge, { flags: ALL_ON }).map((i) => i.id);
    expect(ids).toEqual(["today", "hearings"]);
  });

  it.each(ADMIN_PERSONAS)("shows %s only Manage, at /manage", (_n, persona) => {
    expect(summary(items(persona, { flags: ALL_ON }))).toEqual([
      ["manage", "Manage", "/manage"],
    ]);
  });

  it("shows a judge who can also administer Today, Hearings, Manage in order", () => {
    const { can } = accessValueFor(ME.judge);
    const list = navItemsFor({
      can: (p) => can(p) || p === "admin.access",
      dictationEnabled: true,
      hasHearingRecordings: true,
      recordingsLabel: "Hearing recordings",
      flag: () => true,
    });
    expect(list.map((i) => i.id)).toEqual(["today", "hearings", "manage"]);
  });

  it.each(NEITHER)("shows %s nothing", (_n, persona) => {
    expect(items(persona, { flags: ALL_ON })).toEqual([]);
  });

  it("ignores the dictation flag and the jurisdiction's recordings: Hearings covers both", () => {
    expect(
      items(ME.judge, {
        flags: ALL_ON,
        dictationEnabled: false,
        hasHearingRecordings: false,
      }).map((i) => i.id)
    ).toEqual(["today", "hearings"]);
  });
});

describe("each flag on its own", () => {
  it("shows Today without Hearings and keeps the legacy items", () => {
    expect(
      items(ME.judge, { flags: ["redesign_today"] }).map((i) => i.id)
    ).toEqual(["today", "decisions", "recordings"]);
  });

  it("shows Hearings without Today and drops the legacy items", () => {
    expect(
      items(ME.judge, { flags: ["redesign_hearings"] }).map((i) => i.id)
    ).toEqual(["hearings"]);
  });

  it("never shows Today or Hearings without their flags, for anyone", () => {
    for (const [, persona] of [
      ...JUDGE_PERSONAS,
      ...ADMIN_PERSONAS,
      ...NEITHER,
    ]) {
      const ids = items(persona, { flags: ["redesign_manage"] }).map(
        (i) => i.id
      );
      expect(ids).not.toContain("today");
      expect(ids).not.toContain("hearings");
    }
  });

  it("points Manage at /manage only with its flag", () => {
    expect(items(ME.jurisdictionAdministrator)[0].href).toBe("/admin");
    expect(
      items(ME.jurisdictionAdministrator, { flags: ["redesign_manage"] })[0]
        .href
    ).toBe("/manage");
  });

  it("shows Today and Hearings to an administrator-only user never, flags or no flags", () => {
    expect(items(ME.sysadminOnly, { flags: ALL_ON }).map((i) => i.id)).toEqual([
      "manage",
    ]);
  });
});

describe("the waiting-requests badge slot", () => {
  it("is on Manage only for someone who can approve requests", () => {
    expect(items(ME.jurisdictionAdministrator)[0].badge).toBe(
      "waitingRequests"
    );
    expect(
      items(ME.jurisdictionAdministrator, { flags: ALL_ON })[0].badge
    ).toBe("waitingRequests");
  });

  it("is absent for an administrator who cannot approve", () => {
    for (const persona of [
      ME.legalTextManager,
      ME.jurisdictionSuperAdministrator,
      ME.sysadminOnly,
    ]) {
      expect(items(persona)[0]).not.toHaveProperty("badge");
    }
  });

  it("is on no other item", () => {
    for (const item of items(ME.judge, { flags: ALL_ON })) {
      expect(item).not.toHaveProperty("badge");
    }
  });
});

describe("which item is current", () => {
  const current = (
    persona: MeResponse,
    pathname: string | null,
    flags: readonly string[]
  ) =>
    items(persona, { flags })
      .filter((i) => i.matches(pathname))
      .map((i) => i.id);

  it("marks Today only on exactly /today", () => {
    expect(current(ME.judge, "/today", ALL_ON)).toEqual(["today"]);
    expect(current(ME.judge, "/", ALL_ON)).toEqual([]);
    expect(current(ME.judge, "/today/x", ALL_ON)).toEqual([]);
    expect(current(ME.judge, "/hearings", ALL_ON)).toEqual(["hearings"]);
    expect(current(ME.judge, "/help", ALL_ON)).toEqual([]);
    expect(current(ME.judge, null, ALL_ON)).toEqual([]);
  });

  it("marks Hearings for the list, its pages and the workspace", () => {
    for (const path of [
      "/hearings",
      "/hearings/new",
      "/hearings/add-recording",
      "/hearing/h1/transcript",
      "/hearing/h1/notes/background",
      "/hearing/current/notes",
    ]) {
      expect(current(ME.judge, path, ALL_ON)).toEqual(["hearings"]);
    }
  });

  it("does not mix /hearing with /hearings by prefix alone", () => {
    expect(current(ME.judge, "/hearingsx", ALL_ON)).toEqual([]);
  });

  it("marks legacy Decisions for /decisions and /record but not /recording", () => {
    expect(current(ME.judge, "/decisions", [])).toEqual(["decisions"]);
    expect(current(ME.judge, "/record", [])).toEqual(["decisions"]);
    expect(current(ME.judge, "/recording", [])).toEqual(["recordings"]);
    expect(current(ME.judge, "/recording/jobs/j1", [])).toEqual(["recordings"]);
  });

  it("marks Manage for /manage and /admin and below", () => {
    for (const path of ["/manage", "/manage/people", "/admin", "/admin/x"]) {
      expect(current(ME.jurisdictionAdministrator, path, ALL_ON)).toEqual([
        "manage",
      ]);
    }
    expect(
      current(ME.jurisdictionAdministrator, "/administrators", [])
    ).toEqual([]);
  });
});

// An address the navigation or a home link offers must be one a page is served
// at, and the item must be current on that very address (AC-X9). Before this
// test Today's item pointed at `/` while its page was `/today`, so no item was
// current on the page and the links bounced through the welcome page.
describe("every offered address is served by a page, and is current on it", () => {
  const everyone: [string, MeResponse][] = [
    ...JUDGE_PERSONAS,
    ...ADMIN_PERSONAS,
    ...NEITHER,
  ];
  const flagSets: (readonly string[])[] = [
    [],
    ...FLAGS.map((f) => [f]),
    ALL_ON,
  ];
  const pathOf = (href: string) => href.split(/[?#]/)[0];
  // Where each item's page is served: the app/ folder the page lives in, written out
  // here on purpose so that a changed constant cannot change the expectation with it.
  const SERVED_AT: Record<string, string> = {
    today: "/today", // app/today/page.tsx
    hearings: "/hearings", // app/hearings/page.tsx
    decisions: "/decisions", // app/decisions/page.tsx
    recordings: "/recording", // app/recording/page.tsx
  };
  const MANAGE_AT = ["/admin", "/manage"]; // app/admin, app/manage

  it.each(everyone)("%s", (_n, persona) => {
    for (const flags of flagSets) {
      for (const item of items(persona, { flags })) {
        const path = pathOf(item.href);
        expect(
          pageRouteOf(path),
          `${item.id} -> ${item.href} (flags ${flags.join(",") || "none"}) is not a page`
        ).not.toBe("/:not-found");
        expect(PAGE_ROUTES).toContain(pageRouteOf(path));
        if (item.id === "manage") {
          expect(MANAGE_AT).toContain(path);
        } else {
          expect(path, `${item.id} is served at ${SERVED_AT[item.id]}`).toBe(
            SERVED_AT[item.id]
          );
        }
        expect(
          item.matches(path),
          `${item.id} is not current on its own address ${item.href}`
        ).toBe(true);
      }
      const { can, assignments } = accessValueFor(persona);
      const home = homeFor({
        can,
        assignments,
        flag: (name) => flags.includes(name),
      });
      expect(pageRouteOf(pathOf(home)), `home ${home}`).not.toBe("/:not-found");
      // The brand link and the Today item agree: one address for Today.
      const today = items(persona, { flags }).find((i) => i.id === "today");
      if (today) expect(home).toBe(today.href);
    }
  });
});
