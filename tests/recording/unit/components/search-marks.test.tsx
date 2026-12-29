import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import {
  MarkedText,
  markClassName,
} from "@/components/recording/transcript/search-marks";

const classesOf = (current: boolean, opens: boolean, closes: boolean) =>
  markClassName({ current, opens, closes }).split(" ");

describe("markClassName", () => {
  it("rounds a match drawn in parts only at its ends", () => {
    const rounding = (opens: boolean, closes: boolean) =>
      classesOf(false, opens, closes).filter((c) => c.startsWith("rounded"));
    expect(rounding(true, true)).toEqual(["rounded-sm"]);
    expect(rounding(true, false)).toEqual(["rounded-l-sm"]);
    expect(rounding(false, true)).toEqual(["rounded-r-sm"]);
    expect(rounding(false, false)).toEqual([]);
  });

  it("outlines only the current match, and a match drawn in parts only along its outside", () => {
    const clipping = (opens: boolean, closes: boolean) =>
      classesOf(true, opens, closes).filter((c) => c.startsWith("[clip-path"));
    expect(classesOf(true, true, true)).toContain("ring-2");
    expect(classesOf(false, true, true)).not.toContain("ring-2");
    expect(clipping(true, true)).toEqual([]);
    expect(clipping(true, false)).toEqual([
      "[clip-path:inset(-3px_0_-3px_-3px)]",
    ]);
    expect(clipping(false, true)).toEqual([
      "[clip-path:inset(-3px_-3px_-3px_0)]",
    ]);
    expect(clipping(false, false)).toEqual(["[clip-path:inset(-3px_0)]"]);
    expect(
      classesOf(false, false, false).filter((c) => c.startsWith("[clip-path"))
    ).toEqual([]);
  });

  it("underlines every match, current or not, but only inside the workspace's Transcript tab", () => {
    // S-3.5: yellow plus a cue that is not colour. The variant is scoped, so the legacy hearing
    // page (no data-slot=transcript-tab) draws what it always did.
    for (const current of [true, false]) {
      const classes = classesOf(current, true, true);
      expect(classes).toContain("[[data-slot=transcript-tab]_&]:underline");
      expect(classes).toContain("[[data-slot=transcript-tab]_&]:decoration-2");
      expect(classes.filter((c) => /^(underline|decoration-)/.test(c))).toEqual(
        []
      );
    }
  });
});

describe("the underline in the compiled CSS", () => {
  // The class strings above can pass while Tailwind generates nothing: it finds classes by
  // scanning the source for whole literals, so a class built with a template string is never
  // seen. This scans the real file the way the build does and compiles what it finds.
  let css = "";
  beforeAll(async () => {
    const root = process.cwd();
    const file = "components/recording/transcript/search-marks.tsx";
    const scanner = new Scanner({
      sources: [{ base: root, pattern: file, negated: false }],
    });
    const candidates = scanner.scan();
    const globals = path.join(root, "app/globals.css");
    const compiler = await compile(readFileSync(globals, "utf8"), {
      base: path.dirname(globals),
      onDependency: () => undefined,
    });
    css = compiler.build(candidates);
  });

  it("generates the scoped underline, its colour, thickness and offset", () => {
    const body = (cls: string) => {
      const at = css.indexOf(cls);
      expect(at, `no rule for ${cls}`).toBeGreaterThanOrEqual(0);
      return css.slice(css.indexOf("{", at), css.indexOf("}", at));
    };
    const scope = "\\[\\[data-slot\\=transcript-tab\\]_\\&\\]\\:";
    expect(body(`.${scope}underline`)).toContain(
      "text-decoration-line: underline"
    );
    expect(body(`.${scope}decoration-foreground`)).toContain(
      "text-decoration-color"
    );
    expect(body(`.${scope}decoration-2`)).toContain(
      "text-decoration-thickness: 2px"
    );
    expect(body(`.${scope}underline-offset-2`)).toContain(
      "text-underline-offset: 2px"
    );
  });

  it("scopes the rule under the Transcript tab, so the legacy page is not underlined", () => {
    expect(css).toMatch(
      /underline \{\s*\[data-slot=transcript-tab\] & \{\s*text-decoration-line: underline;/
    );
  });
});

describe("MarkedText", () => {
  it("keeps the words around its marks, and says which is the current one", () => {
    const text = "the claim and the claim here";
    const { container } = render(
      <p>
        <MarkedText
          text={text}
          at={0}
          marks={{
            ranges: [
              [4, 9],
              [18, 23],
            ],
            current: 1,
          }}
        />
      </p>
    );

    expect(container.textContent).toBe(text);
    const marks = Array.from(container.querySelectorAll("mark"));
    expect(marks.map((mark) => mark.textContent)).toEqual(["claim", "claim"]);
    expect(
      marks.map((mark) => mark.getAttribute("data-search-current"))
    ).toEqual([null, ""]);
  });
});
