import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clampProgress, Progress } from "@/components/ui/progress";

describe("Progress (DIAAT-550a)", () => {
  it("a caller's own height replaces the variable-driven one", () => {
    const { container } = render(
      <Progress aria-label="x" value={1} className="h-4" />
    );
    const c = (container.firstElementChild as HTMLElement).className;
    expect(c).not.toContain("h-[var(--progress-h)]");
    expect(c.split(/\s+/)).toContain("h-4");
  });

  it("is a progressbar with its bounds and value", () => {
    render(<Progress aria-label="Upload" value={40} />);
    const bar = screen.getByRole("progressbar", { name: "Upload" });
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.getAttribute("aria-valuenow")).toBe("40");
    expect(
      (bar.querySelector('[data-slot="progress-bar"]') as HTMLElement).style
        .width
    ).toBe("40%");
  });

  it.each([
    [-5, 0],
    [0, 0],
    [100, 100],
    [250, 100],
    [Number.NaN, 0],
  ])("clamps %s to %s", (input, expected) => {
    expect(clampProgress(input)).toBe(expected);
    render(<Progress aria-label="x" value={input} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      String(expected)
    );
  });

  it("is indeterminate with no value: no aria-valuenow, and no motion", () => {
    const { container } = render(<Progress aria-label="Working" />);
    const bar = screen.getByRole("progressbar");
    expect(bar.hasAttribute("aria-valuenow")).toBe(false);
    expect(bar.getAttribute("data-state")).toBe("indeterminate");
    expect(container.innerHTML).not.toMatch(/pulse|animate/);
  });

  it("can be named by aria-labelledby", () => {
    render(
      <>
        <span id="l">Transcribing</span>
        <Progress aria-labelledby="l" value={10} />
      </>
    );
    expect(
      screen.getByRole("progressbar", { name: "Transcribing" })
    ).toBeTruthy();
  });

  it("is 6 px high under .bn and 8 px without it, fully rounded, on the surface-3 track with an accent bar", () => {
    const { container } = render(<Progress aria-label="x" value={1} />);
    const track = container.firstElementChild as HTMLElement;
    const c = track.className.split(/\s+/);
    expect(c).toContain("h-[var(--progress-h)]");
    expect(c).toContain("[--progress-h:0.5rem]");
    expect(c).toContain("[.bn_&]:[--progress-h:0.375rem]");
    expect(track.className).toContain("rounded-full");
    expect(track.className).toContain("--bn-surface-3");
    expect(
      (container.querySelector('[data-slot="progress-bar"]') as HTMLElement)
        .className
    ).toContain("--bn-accent");
  });

  it("requires a name at the type level", () => {
    // @ts-expect-error a progress bar with no aria-label or aria-labelledby does not compile
    const bad = <Progress value={1} />;
    expect(bad).toBeTruthy();
  });
});
