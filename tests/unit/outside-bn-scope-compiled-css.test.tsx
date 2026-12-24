import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JobStatusBadge } from "@/components/recording/job-status/job-status-badge";
import { Progress } from "@/components/ui/progress";

/**
 * The `--bn-*` tokens are defined only under `.bn` (the class `redesign_shell` puts on
 * <html>). With the flag off nothing defines them, so the status colours and the progress
 * height must fall back to what the app had before the redesign. This renders outside any
 * `.bn` element and compiles the real `app/globals.css` for the classes rendered.
 */
let css = "";

function renderStatuses() {
  return render(
    <>
      <JobStatusBadge status="COMPLETED" />
      <JobStatusBadge status="PROCESSING" />
      <JobStatusBadge status="PENDING" />
      <Progress aria-label="Upload" value={40} />
    </>
  );
}

/** The declarations of the rule for `selector` (first match, to the closing brace). */
function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("\n  }", at));
}

beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  const candidates = new Set<string>();
  const view = renderStatuses();
  for (const el of view.container.querySelectorAll("[class]")) {
    for (const c of el.getAttribute("class")?.split(/\s+/) ?? []) {
      if (c) candidates.add(c);
    }
  }
  view.unmount();
  css = compiler.build([...candidates]);
});

describe("outside the .bn scope", () => {
  beforeEach(() => {
    renderStatuses();
  });

  it("renders with no .bn ancestor", () => {
    expect(screen.getByText("Completed").closest(".bn")).toBeNull();
    expect(screen.getByRole("progressbar").closest(".bn")).toBeNull();
  });

  it("Completed is green and Processing is yellow, not the muted fallback", () => {
    const done = screen.getByText("Completed").className;
    const busy = screen.getByText("Processing…").className;
    expect(done).toContain("--bn-success-soft,#dcfce7");
    expect(done).toContain("--bn-success,#166534");
    expect(busy).toContain("--bn-warning-soft,#fef9c3");
    expect(busy).toContain("--bn-warning,#854d0e");
    expect(done).not.toContain("hsl(var(--muted))");
    expect(busy).not.toContain("hsl(var(--muted))");
  });

  it("compiles the fallbacks into the background and text colours", () => {
    expect(
      rule(".bg-\\[color\\:var\\(--bn-success-soft\\,\\#dcfce7\\)\\]")
    ).toMatch(/var\(--bn-success-soft, ?#dcfce7\)/);
    expect(
      rule(".text-\\[color\\:var\\(--bn-success\\,\\#166534\\)\\]")
    ).toMatch(/var\(--bn-success, ?#166534\)/);
    expect(
      rule(".bg-\\[color\\:var\\(--bn-warning-soft\\,\\#fef9c3\\)\\]")
    ).toMatch(/var\(--bn-warning-soft, ?#fef9c3\)/);
    expect(
      rule(".text-\\[color\\:var\\(--bn-warning\\,\\#854d0e\\)\\]")
    ).toMatch(/var\(--bn-warning, ?#854d0e\)/);
  });

  it("Completed, Processing and Pending do not look alike", () => {
    const look = (text: string) =>
      screen
        .getByText(text)
        .className.split(/\s+/)
        .filter((c) => /^(bg|text)-/.test(c))
        .join(" ");
    const looks = new Set([
      look("Completed"),
      look("Processing…"),
      look("Pending"),
    ]);
    expect(looks.size).toBe(3);
  });

  it("the progress track is 8 px high unless .bn scopes it to 6 px", () => {
    expect(rule(".h-\\[var\\(--progress-h\\)\\]")).toContain(
      "height: var(--progress-h)"
    );
    expect(rule(".\\[--progress-h\\:0\\.5rem\\]")).toMatch(
      /--progress-h: ?(0\.5rem|\.5rem)/
    );
    // The 6 px value only applies where the track sits inside `.bn`, and comes later in the
    // sheet than the 8 px default so it wins there.
    const scoped = rule(".\\[\\.bn_\\&\\]\\:\\[--progress-h\\:0\\.375rem\\]");
    expect(scoped).toMatch(/\.bn &/);
    expect(scoped).toContain("--progress-h: 0.375rem");
    expect(css.indexOf("--progress-h: 0.375rem")).toBeGreaterThan(
      css.indexOf("--progress-h: 0.5rem")
    );
  });
});
