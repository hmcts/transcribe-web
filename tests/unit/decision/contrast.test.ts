import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type CssRule,
  contrastRatio,
  GLOBALS_CSS_PATH,
  parseRules,
  readThemeBlocks,
  type TokenSet,
  tokenColour,
} from "../../a11y/token-css";

// decision-21 (DIAAT-538, AC-X11, D16): the contrast of every colour pair the Decision tab draws, read from
// the tokens (app/bn-tokens.css) and tied to the rules in app/globals.css that use them, in light and dark.
// Text needs 4.5:1; borders of controls, focus rings, icons and bars that carry meaning need 3:1.
// jsdom computes no colours, so this is where the Decision tab's chips, badges, margin labels and checklist
// rows are held to the ratios (tests/a11y/contrast.test.ts holds the shared pairs; these are this area's).

const THEMES = ["light", "dark"] as const;
type Theme = (typeof THEMES)[number];

interface Pair {
  /** What it is, in the words of the screen. */
  what: string;
  /** The rule in app/globals.css that draws it, by selector. */
  selector: string;
  /** The declaration of that rule that names the foreground token (a `var(--bn-<fg>`). */
  property: string;
  fg: string;
  bg: string;
  min: 4.5 | 3;
  /** The token the rule's property names when that is not the foreground (a tint whose text is inherited). */
  names?: string;
}

const PAIRS: Pair[] = [
  // The document sheet and its words.
  {
    what: "document text on the sheet",
    selector: ".decision-doc",
    property: "color",
    fg: "text",
    bg: "paper",
    min: 4.5,
  },
  // A marker of a gap or an empty dictated box: the words are in warning colour on the sheet.
  {
    what: "gap marker text on the sheet",
    selector: '.decision-doc [data-state="gap"]',
    property: "color",
    fg: "warning",
    bg: "paper",
    min: 4.5,
  },
  // The gap button: warning words, and a dashed warning border, on a warning tint.
  {
    what: "gap button text on its tint",
    selector: ".decision-doc .decision-slot",
    property: "color",
    fg: "warning",
    bg: "warning-soft",
    min: 4.5,
  },
  {
    what: "gap button border on the sheet",
    selector: ".decision-doc .decision-slot",
    property: "border",
    fg: "warning",
    bg: "paper",
    min: 3,
  },
  // The muted chip (an optional box with nothing to print) and the margin label.
  {
    what: "muted chip text on the page background",
    selector: ".decision-doc .decision-chip",
    property: "color",
    fg: "text-3",
    bg: "surface-2",
    min: 4.5,
  },
  {
    what: "muted chip text on the sheet",
    selector: ".decision-doc .decision-chip",
    property: "color",
    fg: "text-3",
    bg: "paper",
    min: 4.5,
  },
  {
    what: "margin label on the page background",
    selector: ".decision-doc .decision-src",
    property: "color",
    fg: "text-3",
    bg: "surface-2",
    min: 4.5,
  },
  {
    what: "margin label (a caption on the sheet)",
    selector: ".decision-doc .decision-src",
    property: "color",
    fg: "text-3",
    bg: "paper",
    min: 4.5,
  },
  // The colour bar beside a block: it carries meaning with the label next to it; 3:1 as a graphic.
  {
    what: "source bar (accent) on the page background",
    selector: '.decision-src-bar[data-color="accent"]',
    property: "background",
    fg: "accent",
    bg: "surface-2",
    min: 3,
  },
  {
    what: "source bar (muted) on the page background",
    selector: '.decision-src-bar[data-color="text-3"]',
    property: "background",
    fg: "text-3",
    bg: "surface-2",
    min: 3,
  },
  // Show answers from Details: the underline is the cue that is not colour; the tint carries no meaning alone.
  {
    what: "highlighted answer text on its tint",
    selector: '.decision-doc [data-highlight="true"].decision-fv',
    property: "background",
    fg: "text",
    bg: "accent-soft",
    min: 4.5,
    names: "accent-soft",
  },
  {
    what: "highlight underline on the sheet",
    selector: '.decision-doc [data-highlight="true"].decision-fv',
    property: "box-shadow",
    fg: "accent",
    bg: "paper",
    min: 3,
  },
  // The quotes of a box: the time button, and the Remove pill.
  {
    what: "quote time button text on its tint",
    selector: ".decision-doc .decision-cite",
    property: "color",
    fg: "accent-text",
    bg: "accent-soft",
    min: 4.5,
  },
  {
    what: "Remove (quote) text on the sheet",
    selector: ".decision-doc .decision-cite-x",
    property: "color",
    fg: "text-2",
    bg: "surface",
    min: 4.5,
  },
  {
    what: "quote failure text on the sheet",
    selector: ".decision-doc .decision-quotes-failure",
    property: "color",
    fg: "danger",
    bg: "paper",
    min: 4.5,
  },
  // The checklist card: progress bar, rows' icons (each row also has words), the error summary.
  {
    what: "progress track vs. its complete fill",
    selector: ".decision-progress > i",
    property: "background",
    fg: "success",
    bg: "surface-3",
    min: 3,
  },
  {
    what: "progress track vs. its pending fill",
    selector: '.decision-progress[data-pending="true"] > i',
    property: "background",
    fg: "warning",
    bg: "surface-3",
    min: 3,
  },
  {
    what: "checklist done icon on the card",
    selector: '.decision-ci[data-state="ok"] svg',
    property: "color",
    fg: "success",
    bg: "surface",
    min: 3,
  },
  {
    what: "checklist to-do icon on the card",
    selector: '.decision-ci[data-state="todo"] svg',
    property: "color",
    fg: "warning",
    bg: "surface",
    min: 3,
  },
  {
    what: "error summary border on the card",
    selector: ".decision-error-summary",
    property: "border",
    fg: "danger",
    bg: "surface",
    min: 3,
  },
  {
    what: "error summary link text on the card",
    selector: ".decision-error-summary a",
    property: "color",
    fg: "danger",
    bg: "surface",
    min: 4.5,
  },
  // The focus ring on each surface the Decision tab's controls sit on.
  {
    what: "gap button focus ring on the sheet",
    selector: ".decision-doc .decision-slot:focus-visible",
    property: "outline",
    fg: "focus",
    bg: "paper",
    min: 3,
  },
  {
    what: "quote button focus ring on the sheet",
    selector: ".decision-doc .decision-cite:focus-visible",
    property: "outline",
    fg: "focus",
    bg: "paper",
    min: 3,
  },
  {
    what: "focus ring on the page background",
    selector: ".decision-doc .decision-slot:focus-visible",
    property: "outline",
    fg: "focus",
    bg: "surface-2",
    min: 3,
  },
  {
    what: "focus ring on the warning tint",
    selector: ".decision-doc .decision-slot:focus-visible",
    property: "outline",
    fg: "focus",
    bg: "warning-soft",
    min: 3,
  },
  // The edges of the muted chip and of the Remove pill.
  {
    what: "muted chip dashed border on its own background",
    selector: ".decision-doc .decision-chip",
    property: "border",
    fg: "border-input",
    bg: "surface-2",
    min: 3,
  },
  {
    what: "muted chip dashed border on the sheet",
    selector: ".decision-doc .decision-chip",
    property: "border",
    fg: "border-input",
    bg: "paper",
    min: 3,
  },
  {
    what: "Remove (quote) pill border",
    selector: ".decision-doc .decision-cite-x",
    property: "border",
    fg: "border-input",
    bg: "surface",
    min: 3,
  },
];

const CSS = fs.readFileSync(GLOBALS_CSS_PATH, "utf8");
const RULES = parseRules(CSS);
const set: TokenSet = readThemeBlocks();

function rulesFor(selector: string): CssRule[] {
  return RULES.filter(
    (rule) =>
      rule.selectors.includes(selector) &&
      !rule.context.some((c) => /forced-colors|print/.test(c))
  );
}

function colour(theme: Theme, name: string): string {
  return tokenColour(set, theme, name);
}

describe("the rules the pairs are about are in app/globals.css and use the tokens named", () => {
  it.each(PAIRS.map((p) => [p.what, p] as const))("%s", (_what, pair) => {
    const rules = rulesFor(pair.selector);
    expect(rules.length, `no rule for ${pair.selector}`).toBeGreaterThan(0);
    // The foreground token is named by the property of one of its rules (outline and border are
    // shorthands that name the colour; the focus rings name --bn-focus).
    const named = rules.some((rule) =>
      (rule.declarations[pair.property] ?? "").includes(
        `var(--bn-${"names" in pair && pair.names ? pair.names : pair.fg}`
      )
    );
    expect(
      named,
      `${pair.selector} { ${pair.property} } does not use the token the pair is about`
    ).toBe(true);
  });
});

describe("contrast of the Decision tab's colours (AC-X11)", () => {
  for (const theme of THEMES) {
    describe(theme, () => {
      it.each(PAIRS.map((p) => [p.what, p] as const))("%s", (_what, pair) => {
        const fg = colour(theme, pair.fg);
        const bg = colour(theme, pair.bg);
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${theme}: --bn-${pair.fg} (${fg}) on --bn-${pair.bg} (${bg}) is ${ratio.toFixed(2)}:1 for "${pair.what}", needs ${pair.min}:1`
        ).toBeGreaterThanOrEqual(pair.min);
      });
    });
  }

  it("the test fails a pair that is too weak (guards the guard)", () => {
    const weak: TokenSet = {
      light: { "--bn-warning": "#e0a050", "--bn-paper": "#ffffff" },
      dark: {},
    };
    expect(
      contrastRatio(
        tokenColour(weak, "light", "warning"),
        tokenColour(weak, "light", "paper")
      )
    ).toBeLessThan(4.5);
  });
});

describe("every --bn colour the Decision tab's rules name is in a pair above", () => {
  const decisionRules = RULES.filter(
    (rule) =>
      !rule.context.some((c) => /forced-colors|print/.test(c)) &&
      rule.selectors.some((s) => /\.decision-/.test(s))
  );
  const colourProps = [
    "color",
    "background",
    "border",
    "border-color",
    "outline",
    "box-shadow",
  ];
  const named = new Set<string>();
  for (const rule of decisionRules) {
    for (const prop of colourProps) {
      const value = rule.declarations[prop];
      if (!value) continue;
      for (const match of value.matchAll(/var\(--bn-([a-z0-9-]+)/g)) {
        named.add(match[1]);
      }
    }
  }
  const covered = new Set<string>(PAIRS.flatMap((p) => [p.fg, p.bg]));
  // Not a colour of text or of a control: the sheet's own shadow, radii, fonts and the page's border.
  const NOT_A_PAIR = new Set([
    "shadow-2",
    "r",
    "r-lg",
    "font",
    "font-doc",
    "border",
    "border-strong",
  ]);

  it("names at least the tokens this area is known to use", () => {
    for (const token of [
      "warning",
      "text-3",
      "accent-text",
      "success",
      "danger",
      "focus",
    ]) {
      expect(named.has(token), token).toBe(true);
    }
  });

  it("has no colour token that no pair checks", () => {
    const unchecked = [...named].filter(
      (t) => !(covered.has(t) || NOT_A_PAIR.has(t))
    );
    expect(unchecked).toEqual([]);
  });
});

// Forced colours and reduced motion are CSS: jsdom cannot show them, so these read the rules. The browser
// check emulates forced colours on the real page.
describe("forced colours and reduced motion (AC-X11, AC-X13)", () => {
  const inContext = (needle: RegExp) =>
    RULES.filter((rule) => rule.context.some((c) => needle.test(c)));
  const forced = inContext(/forced-colors/);
  const reduced = inContext(/prefers-reduced-motion/);
  const declared = (rules: CssRule[], selector: string, prop: string) =>
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .map((rule) => rule.declarations[prop])
      .filter(Boolean);

  it("the sheet, the chip, the progress track and the error summary keep a border", () => {
    expect(declared(forced, ".decision-doc", "border")).toEqual([
      "1px solid CanvasText",
    ]);
    expect(
      declared(forced, ".decision-doc .decision-chip", "border-color")
    ).toEqual(["CanvasText"]);
    expect(declared(forced, ".decision-progress", "border")).toEqual([
      "1px solid CanvasText",
    ]);
    expect(declared(forced, ".decision-error-summary", "border-color")).toEqual(
      ["CanvasText"]
    );
  });

  it("the gap button keeps its dashed border in a system colour", () => {
    expect(
      declared(forced, ".decision-doc .decision-slot", "border-color")
    ).toEqual(["LinkText"]);
    const base = rulesFor(".decision-doc .decision-slot").map(
      (r) => r.declarations.border
    );
    expect(base.join(" ")).toMatch(/dashed/);
  });

  it("the progress fill and the source bar are system colours, not the tint alone", () => {
    expect(declared(forced, ".decision-progress > i", "background")).toEqual([
      "Highlight",
    ]);
    expect(declared(forced, ".decision-src-bar", "background")).toEqual([
      "CanvasText",
    ]);
  });

  it("the Show answers tint is replaced by an underline in forced colours", () => {
    const lines = forced.flatMap((rule) =>
      rule.selectors.some((s) => s.includes("[data-highlight"))
        ? [rule.declarations["border-bottom"]]
        : []
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toBe("1px solid CanvasText");
  });

  it("the progress bar has no transition under reduced motion", () => {
    expect(declared(reduced, ".decision-progress > i", "transition")).toEqual([
      "none",
    ]);
    expect(
      declared(reduced, ".decision-doc .decision-textbox", "transition")
    ).toEqual(["none"]);
  });
});
