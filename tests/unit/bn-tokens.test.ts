import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FOCUS_RING } from "@/components/ui/focus";
import tailwindConfig from "@/tailwind.config";
import {
  hexToRgb,
  parseHslTriplet,
  parseRules,
  readGlobalsCss,
  readThemeBlocks,
  readToastBlocks,
  readTokensCss,
  tokenColour,
} from "../a11y/token-css";

const TOAST_TOKENS = [
  "--bn-toast-bg",
  "--bn-toast-text",
  "--bn-toast-action",
  "--bn-toast-ok",
  "--bn-toast-warn",
];

/** The shadcn variables and the --bn token each one is computed from. */
const MAP: Array<[string, (theme: "light" | "dark") => string]> = [
  ["--background", () => "bg"],
  ["--foreground", () => "text"],
  ["--card-foreground", () => "text"],
  ["--popover-foreground", () => "text"],
  ["--secondary-foreground", () => "text"],
  ["--accent-foreground", () => "text"],
  ["--card", () => "surface"],
  ["--popover", () => "surface"],
  ["--primary", () => "accent"],
  ["--ring", () => "focus"],
  ["--secondary", () => "surface-2"],
  ["--muted", () => "surface-2"],
  ["--accent", () => "surface-2"],
  ["--muted-foreground", () => "text-2"],
  ["--destructive", () => "danger-solid"],
  ["--border", () => "border"],
  ["--input", () => "border-input"],
];

function hslToRgb([h, s, l]: [number, number, number]): [
  number,
  number,
  number,
] {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) =>
    light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function maxChannelDifference(triplet: string, hex: string): number {
  const got = hslToRgb(parseHslTriplet(triplet));
  const want = hexToRgb(hex);
  return Math.max(...got.map((v, i) => Math.abs(v - want[i])));
}

describe("app/bn-tokens.css", () => {
  const css = readTokensCss();
  const blocks = readThemeBlocks(css);
  const rules = parseRules(css);

  it("defines the light block and the dark block", () => {
    expect(blocks.light["--bn-bg"]).toBe("#f7f7f5");
    expect(blocks.dark["--bn-bg"]).toBe("#0f0f11");
    expect(blocks.light["color-scheme"]).toBe("light");
    expect(blocks.dark["color-scheme"]).toBe("dark");
  });

  describe.each([
    "light",
    "dark",
  ] as const)("%s: the HSL triplets match the hex", (theme) => {
    it.each(MAP)("%s", (variable, tokenFor) => {
      const triplet = blocks[theme][variable];
      expect(
        triplet,
        `${variable} is not defined in the ${theme} block`
      ).toBeDefined();
      const token = tokenFor(theme);
      const hex = tokenColour(blocks, theme, token);
      // 0.6 % of the 0..255 range is 1.53 of a channel.
      expect(
        maxChannelDifference(triplet, hex),
        `${variable} (${triplet}) is not ${hex} (--bn-${token})`
      ).toBeLessThanOrEqual(0.006 * 255);
    });

    it("--primary-foreground and --destructive-foreground are white", () => {
      expect(blocks[theme]["--primary-foreground"]).toBe("0 0% 100%");
      expect(blocks[theme]["--destructive-foreground"]).toBe("0 0% 100%");
    });
  });

  it("sets the radius to 0.625rem under .bn", () => {
    expect(blocks.light["--radius"]).toBe("0.625rem");
  });

  it("defines the shadows, radii, header height and fonts", () => {
    for (const name of [
      "--bn-shadow-1",
      "--bn-shadow-2",
      "--bn-shadow-3",
      "--bn-r-sm",
      "--bn-r",
      "--bn-r-lg",
      "--bn-r-xl",
      "--header-h",
      "--bn-font",
      "--bn-font-display",
      "--bn-font-doc",
      "--bn-mono",
    ]) {
      expect(blocks.light[name], name).toBeDefined();
    }
    expect(blocks.light["--header-h"]).toBe("3.5rem");
    expect(blocks.dark["--bn-shadow-3"]).toBe("0 16px 56px rgba(0, 0, 0, 0.6)");
    expect(blocks.light["--bn-font-doc"]).toContain("Charter");
    // Inter stays loaded by next/font; no font file is added.
    expect(blocks.light["--bn-font"]).toContain('"Inter"');
    expect(css).not.toMatch(/@font-face/);
  });

  describe("flag off changes nothing", () => {
    const ROOTED = [
      /^(html)?\.bn(?![\w-])/,
      /^\.dark \.bn(?![\w-])/,
      /^:where\(\.bn\)/,
    ];

    it("every selector is rooted at .bn, except the five toast tokens", () => {
      const outside: string[] = [];
      for (const rule of rules) {
        for (const selector of rule.selectors) {
          if (ROOTED.some((re) => re.test(selector))) continue;
          const names = Object.keys(rule.declarations);
          const onlyToast =
            [":root", ".dark"].includes(selector) &&
            names.length === TOAST_TOKENS.length &&
            names.every((n) => TOAST_TOKENS.includes(n));
          if (!onlyToast) outside.push(selector);
        }
      }
      expect(outside).toEqual([]);
    });

    it("the toast tokens are on :root and .dark and nowhere under .bn", () => {
      const toast = readToastBlocks(css);
      for (const t of TOAST_TOKENS) {
        expect(toast.light[t], `${t} on :root`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(toast.dark[t], `${t} on .dark`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(blocks.light[t]).toBeUndefined();
        expect(blocks.dark[t]).toBeUndefined();
      }
      expect(toast.light["--bn-toast-bg"]).toBe("#1c1c1f");
      expect(toast.dark["--bn-toast-bg"]).toBe("#2b2b31");
    });

    it("keeps --primary, --accent and --ring in globals.css as they were", () => {
      const globals = readGlobalsCss();
      const base = parseRules(globals).filter((r) =>
        r.context.includes("layer base")
      );
      const rootRule = base.find((r) => r.selectors.includes(":root"));
      const darkRule = base.find((r) => r.selectors.includes(".dark"));
      expect(rootRule?.declarations["--primary"]).toBe("221 85% 45%");
      expect(rootRule?.declarations["--accent"]).toBe("221 85% 45%");
      expect(rootRule?.declarations["--radius"]).toBe("0.5rem");
      expect(darkRule?.declarations["--primary"]).toBe("217 95% 58%");
      expect(darkRule?.declarations["--accent"]).toBe("217 95% 58%");
    });

    it("without `bn`, no rule in the file sets a shadcn variable; with `bn`, --primary resolves to the token", () => {
      const matches = (classes: string[]) => (selector: string) => {
        if (selector === ":root") return true;
        const has = (c: string) => classes.includes(c);
        if (selector === ".dark") return has("dark");
        if (selector === ".bn") return has("bn");
        if (selector === ".bn.dark") return has("bn") && has("dark");
        if (selector === ".dark .bn") return false; // html is one element: handled by .bn.dark
        return false;
      };
      const resolveVar = (
        classes: string[],
        name: string
      ): string | undefined => {
        let value: string | undefined;
        for (const rule of rules) {
          if (rule.context.length > 0) continue;
          if (
            rule.selectors.some(matches(classes)) &&
            name in rule.declarations
          ) {
            value = rule.declarations[name];
          }
        }
        return value;
      };
      for (const name of [
        "--primary",
        "--accent",
        "--ring",
        "--background",
        "--radius",
      ]) {
        expect(resolveVar([], name), `light, no bn: ${name}`).toBeUndefined();
        expect(
          resolveVar(["dark"], name),
          `dark, no bn: ${name}`
        ).toBeUndefined();
      }
      expect(resolveVar(["bn"], "--primary")).toBe("225.2 71.2% 49%");
      expect(resolveVar(["bn", "dark"], "--primary")).toBe("226.2 79.1% 56.9%");
      // The toast tokens are the one exception: present with or without bn.
      expect(resolveVar([], "--bn-toast-bg")).toBe("#1c1c1f");
      expect(resolveVar(["dark"], "--bn-toast-bg")).toBe("#2b2b31");
      expect(resolveVar([], "--bn-bg")).toBeUndefined();
    });

    it("an element given `bn` inside the dark <html> gets the dark values (.dark .bn)", () => {
      expect(blocks.dark["--primary"]).toBeDefined();
      const dark = rules.find((r) => r.selectors.includes(".dark .bn"));
      expect(dark?.selectors).toEqual([".bn.dark", ".dark .bn"]);
    });
  });

  describe("type", () => {
    it("sets the body to 14.5px / 1.5 on the body, not on <html> (rem must not change)", () => {
      const rule = rules.find((r) => r.selectors.includes("html.bn body"));
      expect(rule?.declarations["font-size"]).toBe("14.5px");
      expect(rule?.declarations["line-height"]).toBe("1.5");
      expect(rule?.declarations["-webkit-font-smoothing"]).toBe("antialiased");
      const onHtml = rules.find(
        (r) => r.selectors.includes("html.bn") && "font-size" in r.declarations
      );
      expect(onHtml).toBeUndefined();
    });

    it("writes the heading and helper rules with :where() inside @layer base so utilities win", () => {
      const inBase = rules.filter((r) => r.context.includes("layer base"));
      const h1 = inBase.find((r) => r.selectors.includes(":where(.bn) h1"));
      expect(h1?.declarations["font-size"]).toBe("28px");
      expect(h1?.declarations["font-weight"]).toBe("650");
      const h2 = inBase.find((r) => r.selectors.includes(":where(.bn) h2"));
      expect(h2?.declarations["font-size"]).toBe("19px");
      expect(h2?.declarations["font-weight"]).toBe("620");
      const h3 = inBase.find((r) => r.selectors.includes(":where(.bn) h3"));
      expect(h3?.declarations["font-size"]).toBe("15.5px");
      const shared = inBase.find((r) =>
        r.selectors.includes(":where(.bn) :where(h1, h2, h3, h4)")
      );
      expect(shared?.declarations["letter-spacing"]).toBe("-0.015em");
      expect(shared?.declarations["font-family"]).toBe(
        "var(--bn-font-display)"
      );
      const small = inBase.find((r) =>
        r.selectors.includes(":where(.bn) .small")
      );
      expect(small?.declarations["font-size"]).toBe("13px");
      const xs = inBase.find((r) => r.selectors.includes(":where(.bn) .xs"));
      expect(xs?.declarations["font-size"]).toBe("12px");
      // Nothing that sets a heading or link style sits outside the layer.
      const loose = rules.filter(
        (r) =>
          !r.context.includes("layer base") &&
          r.selectors.some((s) =>
            /(^|[\s>+~])(h[1-4]|a)(?![\w-])/.test(
              s.replace(/\([^()]*\)/g, "()")
            )
          )
      );
      expect(loose.map((r) => r.selectors)).toEqual([]);
    });

    it("makes h1 24px and wrap anywhere under 761px", () => {
      const small = rules.find(
        (r) =>
          r.selectors.includes(":where(.bn) h1") &&
          r.context.some((c) => c.startsWith("media") && c.includes("760px"))
      );
      expect(small?.declarations["font-size"]).toBe("24px");
      expect(small?.declarations["overflow-wrap"]).toBe("anywhere");
    });

    it("underlines links (1px, offset 2px, 2px on hover) except nav items, buttons and menu items", () => {
      const link = rules.find(
        (r) =>
          r.selectors.some((s) => s.startsWith(":where(.bn) a:where(:not(")) &&
          !r.selectors.some((s) => s.endsWith(":hover"))
      );
      expect(link?.declarations["text-decoration"]).toBe("underline");
      expect(link?.declarations["text-underline-offset"]).toBe("2px");
      expect(link?.declarations["text-decoration-thickness"]).toBe("1px");
      const hover = rules.find((r) =>
        r.selectors.some((s) => s.endsWith("):hover"))
      );
      expect(hover?.declarations["text-decoration-thickness"]).toBe("2px");
      const selector = link?.selectors[0] ?? "";
      for (const optOut of [
        "[data-bn-plain]",
        '[role="button"]',
        '[role="menuitem"]',
        '[role="tab"]',
      ]) {
        expect(selector).toContain(optOut);
      }
    });
  });

  describe("focus (AC-X3)", () => {
    it("draws a 3px solid ring 2px off the edge on :focus-visible", () => {
      const rule = rules.find(
        (r) =>
          r.context.length === 0 && r.selectors.includes(".bn :focus-visible")
      );
      expect(rule?.declarations.outline).toBe("3px solid var(--bn-focus)");
      expect(rule?.declarations["outline-offset"]).toBe("2px");
    });

    it("does not stack the shadcn ring on top of the outline", () => {
      const rule = rules.find(
        (r) =>
          r.context.length === 0 && r.selectors.includes(".bn :focus-visible")
      );
      expect(rule?.declarations["--tw-ring-shadow"]).toBe("0 0 #0000");
      expect(rule?.declarations["--tw-ring-offset-shadow"]).toBe("0 0 #0000");
    });

    it("keeps scroll padding so a focused control is not behind the header or the dock", () => {
      const rule = rules.find((r) => r.selectors.includes("html.bn"));
      expect(rule?.declarations["scroll-padding-top"]).toBe(
        "calc(var(--chrome-top) + 1.5rem)"
      );
      expect(rule?.declarations["scroll-padding-bottom"]).toBe(
        "calc(140px + var(--dock-h, 0px) + var(--banner-bottom-h, 0px))"
      );
    });

    it("takes the ring off a script-focused main or heading only", () => {
      const rule = rules.find((r) =>
        r.selectors.some((s) => s.includes('[tabindex="-1"]:focus'))
      );
      expect(rule?.declarations.outline).toBe("none");
      expect(rule?.selectors[0]).toContain("main");
      expect(rule?.selectors[0]).not.toMatch(/^\.bn \[tabindex/);
    });

    it("FOCUS_RING is the 3px outline and no longer the 2px ring", () => {
      expect(FOCUS_RING).toContain("outline-[3px]");
      expect(FOCUS_RING).toContain("focus-visible:outline-offset-2");
      expect(FOCUS_RING).toContain("var(--bn-focus");
      expect(FOCUS_RING).toContain("focus-visible:ring-0");
      expect(FOCUS_RING).not.toContain("ring-2");
      expect(FOCUS_RING).not.toContain("ring-offset-2");
    });
  });

  describe("motion (AC-X12)", () => {
    const reduce = rules.filter((r) =>
      r.context.some((c) => c.includes("prefers-reduced-motion: reduce"))
    );

    it("switches animation and transition off for everything under .bn", () => {
      const all = reduce.find((r) => r.selectors.includes(".bn *"));
      expect(all?.selectors).toEqual([
        ".bn *",
        ".bn *::before",
        ".bn *::after",
      ]);
      expect(all?.declarations.animation).toBe("none !important");
      expect(all?.declarations.transition).toBe("none !important");
    });

    it("also switches smooth scrolling off (app/layout.tsx puts scroll-smooth on <html>)", () => {
      const html = reduce.find((r) => r.selectors.includes("html.bn"));
      expect(html?.declarations["scroll-behavior"]).toBe("auto !important");
    });

    it("has no pulsing keyframes of its own (the live-recording dot is the only pulse)", () => {
      expect(css).not.toMatch(/@keyframes/);
      expect(css).not.toMatch(/animation:\s*[^;]*pulse/);
    });
  });

  describe("forced colours (AC-X11)", () => {
    const forced = rules.filter((r) =>
      r.context.some((c) => c.includes("forced-colors: active"))
    );

    it("has a forced-colors block", () => {
      expect(forced.length).toBeGreaterThan(0);
    });

    it("keeps a CanvasText border on badges, tags, toggles, buttons and the avatar", () => {
      const rule = forced.find(
        (r) => r.declarations.border === "1px solid CanvasText"
      );
      expect(rule).toBeDefined();
      const joined = rule?.selectors.join(" ") ?? "";
      for (const part of ["badge", "tag", "toggle", "avatar", "button"]) {
        expect(joined, part).toContain(part);
      }
    });

    it("draws the focus ring in Highlight", () => {
      const rule = forced.find((r) =>
        r.selectors.includes(".bn :focus-visible")
      );
      expect(rule?.declarations.outline).toBe("3px solid Highlight");
    });

    // The state rule and the focus rule have equal specificity, so the later one wins. The
    // state rule must therefore not match a focused control at all, or the 3 px ring is lost.
    const stateRule = forced.find((r) =>
      r.selectors.some((sel) => sel.includes("[aria-pressed"))
    );

    it("does not let the pressed/current outline override the focus ring", () => {
      expect(stateRule).toBeDefined();
      for (const sel of stateRule?.selectors ?? []) {
        expect(sel, sel).toContain(":not(:focus-visible)");
      }
      // Cascade model: a focused, pressed element. Only rules whose selector can match it
      // (no :not(:focus-visible)) take part; of those, the outline must be the 3 px ring.
      const matching = forced.filter(
        (r) =>
          r.declarations.outline &&
          r.selectors.some(
            (sel) =>
              !sel.includes(":not(:focus-visible)") &&
              (sel === ".bn :focus-visible" ||
                sel.includes("[aria-pressed") ||
                sel.includes("[aria-current"))
          )
      );
      expect(matching.map((r) => r.declarations.outline)).toEqual([
        "3px solid Highlight",
      ]);
    });

    it("does not outline aria-current=false", () => {
      const current = stateRule?.selectors.find((sel) =>
        sel.includes("[aria-current")
      );
      expect(current).toContain(':not([aria-current="false"])');
    });

    it("outlines the pressed and current states, and focused inputs, in Highlight", () => {
      const pressed = stateRule;
      expect(pressed?.selectors).toContain(
        '.bn [aria-pressed="true"]:not(:focus-visible)'
      );
      expect(pressed?.selectors).toContain(
        '.bn [aria-current]:not([aria-current="false"]):not(:focus-visible)'
      );
      expect(pressed?.declarations.outline).toBe("2px solid Highlight");
      expect(pressed?.declarations["outline-offset"]).toBe("1px");
      const input = forced.find((r) => r.selectors.includes(".bn input:focus"));
      expect(input?.declarations.outline).toBe("2px solid Highlight");
    });
  });
});

describe("app/globals.css", () => {
  it("imports the tokens directly after tailwindcss", () => {
    const lines = readGlobalsCss()
      .split("\n")
      .filter((l) => l.startsWith("@import"));
    expect(lines.slice(0, 2)).toEqual([
      '@import "tailwindcss";',
      '@import "./bn-tokens.css";',
    ]);
  });
});

describe("tailwind.config.ts", () => {
  const colors = (tailwindConfig.theme?.extend?.colors ?? {}) as Record<
    string,
    string | Record<string, string>
  >;
  const tokens = readThemeBlocks();
  const toast = readToastBlocks();

  it("adds success, warning, danger, rec, accent-soft and accent-text as var(--bn-...)", () => {
    expect(colors.success).toEqual({
      DEFAULT: "var(--bn-success)",
      soft: "var(--bn-success-soft)",
    });
    expect(colors.warning).toEqual({
      DEFAULT: "var(--bn-warning)",
      soft: "var(--bn-warning-soft)",
    });
    expect(colors.danger).toMatchObject({
      DEFAULT: "var(--bn-danger)",
      soft: "var(--bn-danger-soft)",
    });
    expect(colors.rec).toBe("var(--bn-rec)");
    expect(colors["accent-soft"]).toBe("var(--bn-accent-soft)");
    expect(colors["accent-text"]).toBe("var(--bn-accent-text)");
  });

  it("keeps the shadcn colours as hsl(var(--x))", () => {
    expect(colors.primary).toMatchObject({ DEFAULT: "hsl(var(--primary))" });
    expect(colors.accent).toMatchObject({ DEFAULT: "hsl(var(--accent))" });
  });

  it("only points at tokens that exist", () => {
    const text = JSON.stringify(colors);
    const used = [...text.matchAll(/var\((--bn-[a-z0-9-]+)\)/g)].map(
      (m) => m[1]
    );
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) {
      expect(tokens.light[name] ?? toast.light[name], name).toBeDefined();
      expect(tokens.dark[name] ?? tokens.light[name], name).toBeDefined();
    }
  });

  it("adds the doc font family", () => {
    const family = tailwindConfig.theme?.extend?.fontFamily as Record<
      string,
      string[]
    >;
    expect(family.doc).toEqual(["var(--bn-font-doc)"]);
  });
});

describe("source guard: --accent is a neutral surface under .bn", () => {
  // Under .bn, bg-accent is the neutral hover surface. A use that meant "brand blue" must say
  // `primary`. Hover and selected backgrounds (bg-accent with text-accent-foreground) are fine;
  // a border, ring or text colour, or a tint of accent, is a brand-blue use.
  const ROOTS = ["app", "components", "hooks", "lib", "providers"];
  const BRAND_BLUE =
    /(?<![\w-])(?:[\w[\]=:-]+:)?(?:(?:border|ring|text|from|to|via|outline|fill|stroke|decoration|caret|divide)-accent(?![\w-])|bg-accent\/\d+)/g;

  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) sourceFiles(full, out);
      else if (/\.(tsx?|jsx?)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  it("finds no brand-blue use of accent in source", () => {
    const hits: string[] = [];
    for (const root of ROOTS) {
      const dir = path.join(process.cwd(), root);
      if (!fs.existsSync(dir)) continue;
      for (const file of sourceFiles(dir)) {
        const text = fs.readFileSync(file, "utf8");
        for (const m of text.matchAll(BRAND_BLUE)) {
          hits.push(`${path.relative(process.cwd(), file)}: ${m[0]}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("the guard does catch the old transcript-editor classes", () => {
    const old =
      "focus-visible:border-accent focus-visible:bg-accent/15 focus-visible:ring-accent dark:focus-visible:ring-accent";
    expect([...old.matchAll(BRAND_BLUE)].length).toBe(4);
    expect([
      ..."hover:bg-accent hover:text-accent-foreground".matchAll(BRAND_BLUE),
    ]).toEqual([]);
  });
});
