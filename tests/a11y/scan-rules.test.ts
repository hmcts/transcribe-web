import { describe, expect, it } from "vitest";
import type { A11yException } from "./exceptions";
import {
  AXE_TAGS,
  type AxeViolation,
  applyExceptions,
  baselineKey,
  compareToBaseline,
  describeViolations,
  isMissingModule,
  previewWorkingAs,
  SIZES,
  signInSkipReason,
  strayedFrom,
  violationCount,
} from "./scan-rules";

const EXCEPTION: A11yException = {
  rule: "color-contrast",
  criterion: "1.4.3",
  route: "/help",
  selector: ".banner",
  owner: "Accessibility lead",
  reviewBy: "2027-03-01",
  reason: "x",
};

const contrast: AxeViolation = {
  id: "color-contrast",
  impact: "serious",
  help: "Elements must meet contrast",
  nodes: [{ target: [".banner"] }, { target: [".other"] }],
};
const label: AxeViolation = { id: "label", nodes: [{ target: ["#name"] }] };

describe("the scan's tags", () => {
  it("are the five the build fails on", () => {
    expect([...AXE_TAGS]).toEqual([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
    ]);
  });
});

describe("the scan's sizes", () => {
  it("cover the full width, the 761 to 960 px range the layouts change in, and the phone", () => {
    expect(SIZES.map((size) => `${size.width}x${size.height}`)).toEqual([
      "1280x800",
      "800x600",
      "320x640",
    ]);
    const widths = SIZES.map((size) => size.width);
    expect(new Set(widths).size).toBe(widths.length);
    expect(widths.some((width) => width >= 761 && width <= 960)).toBe(true);
  });

  it("key the ratchet by width, so each size has its own count", () => {
    const keys = SIZES.map((size) => baselineKey("/help", "light", size.width));
    expect(new Set(keys).size).toBe(SIZES.length);
  });
});

describe("applyExceptions", () => {
  it("removes the node an exception names, on its route and rule", () => {
    const left = applyExceptions([contrast, label], "/help", [EXCEPTION]);
    expect(left.map((each) => each.id)).toEqual(["color-contrast", "label"]);
    expect(left[0].nodes).toEqual([{ target: [".other"] }]);
  });

  it("drops a violation with no node left", () => {
    const only: AxeViolation = {
      ...contrast,
      nodes: [{ target: [".banner"] }],
    };
    expect(applyExceptions([only], "/help", [EXCEPTION])).toEqual([]);
  });

  it("matches a selector of a nested (shadow or frame) target", () => {
    const nested: AxeViolation = {
      id: "color-contrast",
      nodes: [{ target: [["iframe", ".banner"]] }],
    };
    const exception = { ...EXCEPTION, selector: "iframe .banner" };
    expect(applyExceptions([nested], "/help", [exception])).toEqual([]);
  });

  it("does not apply on another route or to another rule", () => {
    expect(applyExceptions([contrast], "/privacy", [EXCEPTION])).toEqual([
      contrast,
    ]);
    expect(
      applyExceptions([contrast], "/help", [{ ...EXCEPTION, rule: "label" }])
    ).toEqual([contrast]);
  });

  it("does not change what it was given", () => {
    const before = JSON.stringify([contrast]);
    applyExceptions([contrast], "/help", [EXCEPTION]);
    expect(JSON.stringify([contrast])).toBe(before);
  });
});

describe("counting and describing", () => {
  it("counts elements, not rules", () => {
    expect(violationCount([contrast, label])).toBe(3);
    expect(violationCount([])).toBe(0);
  });

  it("names the rule, the element and the help address", () => {
    const text = describeViolations([
      { ...contrast, helpUrl: "https://dequeuniversity.com/x" },
    ]);
    expect(text).toContain("color-contrast (serious)");
    expect(text).toContain(".banner");
    expect(text).toContain("https://dequeuniversity.com/x");
  });

  it("shortens a long list of elements", () => {
    const many: AxeViolation = {
      id: "r",
      nodes: Array.from({ length: 8 }, (_, at) => ({ target: [`#n${at}`] })),
    };
    expect(describeViolations([many])).toContain("and 3 more");
  });
});

describe("the ratchet", () => {
  const KEY = baselineKey("/help", "dark", 320);

  it("keys a count by route, scheme and width", () => {
    expect(KEY).toBe("/help|dark|320");
  });

  it("passes at or under the recorded count", () => {
    expect(compareToBaseline(KEY, 3, { [KEY]: 3 }).ok).toBe(true);
    expect(compareToBaseline(KEY, 1, { [KEY]: 3 }).ok).toBe(true);
  });

  it("fails when the count went up, and says by how much it was", () => {
    const result = compareToBaseline(KEY, 4, { [KEY]: 3 });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("up from 3");
  });

  it("with nothing recorded, passes a clean page and fails a page with findings", () => {
    expect(compareToBaseline(KEY, 0, {}).ok).toBe(true);
    const result = compareToBaseline(KEY, 2, {});
    expect(result.ok).toBe(false);
    expect(result.message).toContain("A11Y_UPDATE_BASELINE=1");
  });

  it("holds a page to zero when zero is recorded", () => {
    expect(compareToBaseline(KEY, 1, { [KEY]: 0 }).ok).toBe(false);
  });
});

describe("previewWorkingAs", () => {
  it("names the chooser button for a persona a preview can be", () => {
    expect(previewWorkingAs("judge-iac")).toBe(
      "Immigration and Asylum Chamber as judge"
    );
  });

  it("has none for a persona a preview user cannot be", () => {
    expect(previewWorkingAs("no-role")).toBeUndefined();
    expect(previewWorkingAs("multi")).toBeUndefined();
    expect(previewWorkingAs("signed-out")).toBeUndefined();
  });
});

describe("isMissingModule", () => {
  const NAME = "@axe-core/playwright";

  it("is true when the package itself is missing (require and import wording)", () => {
    expect(
      isMissingModule(
        new Error(`Cannot find module '${NAME}'\nRequire stack:\n- /x/y.ts`),
        NAME
      )
    ).toBe(true);
    expect(
      isMissingModule(
        new Error(`Cannot find package '${NAME}' imported from /x/y.ts`),
        NAME
      )
    ).toBe(true);
  });

  it("is false when a package it needs is missing, even if its path is in the stack", () => {
    const error = new Error(
      `Cannot find module 'axe-core'\nRequire stack:\n- /x/node_modules/${NAME}/dist/index.js`
    );
    expect(isMissingModule(error, NAME)).toBe(false);
  });

  it("is false for other errors and non-errors", () => {
    expect(isMissingModule(new Error("boom"), NAME)).toBe(false);
    expect(isMissingModule(undefined, NAME)).toBe(false);
    expect(isMissingModule("Cannot find module", NAME)).toBe(false);
  });
});

describe("signInSkipReason", () => {
  const unavailable = { kind: "unavailable", reason: "no role here" } as const;
  const broken = { kind: "broken", reason: "chooser never shown" } as const;

  it("skips a persona that cannot exist here, required or not", () => {
    expect(signInSkipReason(unavailable, false)).toBe("no role here");
    expect(signInSkipReason(unavailable, true)).toBe("no role here");
  });

  it("skips a broken sign-in when axe is not required", () => {
    expect(signInSkipReason(broken, false)).toBe("chooser never shown");
  });

  it("fails a broken sign-in when axe is required", () => {
    expect(() => signInSkipReason(broken, true)).toThrow(
      /A11Y_REQUIRE_AXE=1.*chooser never shown/
    );
  });
});

describe("strayedFrom", () => {
  it("is empty when the visit ended where it was sent", () => {
    expect(
      strayedFrom(
        "http://localhost:3100/hearing/current/decision?x=1",
        "/hearing/current/decision"
      )
    ).toBe("");
  });

  it("names the page the visit ended on when a flag redirected it", () => {
    expect(
      strayedFrom(
        "http://localhost:3100/hearing/current/notes",
        "/hearing/current/decision"
      )
    ).toMatch(/ended on \/hearing\/current\/notes.*flag/);
  });
});
