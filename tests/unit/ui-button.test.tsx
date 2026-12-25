import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const cls = (opts?: Parameters<typeof buttonVariants>[0]) =>
  buttonVariants(opts).split(/\s+/);

afterEach(() => vi.restoreAllMocks());

describe("Button variants (DIAAT-550a)", () => {
  it("keeps every existing variant name working", () => {
    for (const variant of [
      "default",
      "destructive",
      "outline",
      "secondary",
      "ghost",
      "link",
    ] as const) {
      expect(buttonVariants({ variant })).toContain("inline-flex");
    }
  });

  it("default is the only filled accent style (AC-X16)", () => {
    expect(cls({ variant: "default" })).toContain("bg-primary");
    expect(cls({ variant: "outline" })).not.toContain("bg-primary");
    expect(cls({ variant: "ghost" })).not.toContain("bg-primary");
    expect(cls({ variant: "danger" })).not.toContain("bg-primary");
  });

  it("danger is danger-coloured text on a transparent button with a strong border", () => {
    const c = buttonVariants({ variant: "danger" });
    expect(c).toContain("bg-transparent");
    expect(c).toContain("--bn-danger,");
    expect(c).toContain("--bn-border-strong");
    expect(c).toContain("border");
  });

  it("danger-solid is white on the solid danger token, not on --bn-danger", () => {
    const c = buttonVariants({ variant: "danger-solid" });
    expect(c).toContain("--bn-danger-solid");
    expect(c).not.toContain("--bn-danger,");
    expect(c).toContain("text-destructive-foreground");
  });

  it("outline is the prototype's plain button under the flag", () => {
    const c = buttonVariants({ variant: "outline" });
    expect(c).toContain("[.bn_&]:bg-[color:var(--bn-surface)]");
    expect(c).toContain("[.bn_&]:border-[color:var(--bn-border-strong)]");
    expect(c).toContain("[.bn_&]:hover:bg-[color:var(--bn-surface-2)]");
  });

  it("default hovers to the accent-hover token under the flag", () => {
    expect(buttonVariants()).toContain(
      "[.bn_&]:hover:bg-[color:var(--bn-accent-hover)]"
    );
  });

  it("the new variants are not underlined when rendered as a link", () => {
    expect(cls({ variant: "danger" })).toContain("no-underline");
    expect(cls({ variant: "danger-solid" })).toContain("no-underline");
  });
});

describe("Button sizes", () => {
  it.each([
    ["default", "[.bn_&]:[--btn-h:2.25rem]"], // 36 px
    ["sm", "[.bn_&]:[--btn-h:1.875rem]"], // 30 px
    ["lg", "[--btn-h:2.75rem]"], // 44 px
    ["icon", "[.bn_&]:[--btn-h:2.25rem]"], // 36 x 36
    ["icon-sm", "[.bn_&]:[--btn-h:1.875rem]"], // 30 x 30
  ] as const)("%s has the prototype height under the flag", (size, token) => {
    expect(cls({ size })).toContain(token);
  });

  it("keeps the old heights with the flag off", () => {
    expect(cls({ size: "default" })).toContain("[--btn-h:2.5rem]");
    expect(cls({ size: "sm" })).toContain("[--btn-h:2.25rem]");
    expect(cls({ size: "lg" })).toContain("[--btn-h:2.75rem]");
    expect(cls({ size: "icon" })).toContain("[--btn-h:2.5rem]");
  });

  it("icon sizes are square", () => {
    for (const size of ["icon", "icon-sm"] as const) {
      const c = cls({ size });
      expect(c).toContain("h-[var(--btn-h)]");
      expect(c).toContain("w-[var(--btn-h)]");
    }
  });

  it("no size is under 24 px (AC-X4)", () => {
    const px: number[] = [];
    for (const size of ["default", "sm", "lg", "icon", "icon-sm"] as const) {
      for (const c of cls({ size })) {
        const rem = /^(?:\[\.bn_&\]:)?\[--btn-h:([\d.]+)rem\]$/.exec(c);
        if (rem) px.push(Number(rem[1]) * 16);
      }
    }
    expect(px.length).toBeGreaterThanOrEqual(9);
    expect(Math.min(...px)).toBeGreaterThanOrEqual(24);
  });

  it("a caller's own size class replaces the variable-driven one", () => {
    const merged = cn(buttonVariants({ size: "default", className: "h-8" }));
    expect(merged).not.toContain("h-[var(--btn-h)]");
    expect(merged.split(" ")).toContain("h-8");
    const round = cn(buttonVariants({ className: "rounded-full" }));
    expect(round).not.toContain("rounded-[var(--btn-r)]");
    const sq = cn(buttonVariants({ size: "icon", className: "size-8 p-0" }));
    expect(sq).not.toContain("w-[var(--btn-h)]");
    expect(sq).not.toContain("h-[var(--btn-h)]");
  });

  it("a caller's gap or text size replaces the variable-driven one", () => {
    const gap = cn(buttonVariants({ className: "gap-1" }));
    expect(gap).not.toContain("gap-[var(--btn-gap)]");
    expect(gap.split(" ")).toContain("gap-1");
    const small = cn(buttonVariants({ size: "sm", className: "text-xs" }));
    expect(small).not.toContain("text-[length:var(--btn-fs)]");
    expect(small.split(" ")).toContain("text-xs");
  });

  it("presses by half a pixel under the flag and not with reduced motion", () => {
    const c = buttonVariants();
    expect(c).toContain("[.bn_&]:active:translate-y-[.5px]");
    expect(c).toContain("[.bn_&]:motion-reduce:active:translate-y-0");
  });
});

describe("Button disabled that explains itself", () => {
  it("aria-disabled looks disabled, stays focusable, and still calls onClick", async () => {
    const onClick = vi.fn();
    render(
      <Button aria-disabled="true" onClick={onClick}>
        Issue
      </Button>
    );
    const btn = screen.getByRole("button", { name: "Issue" });
    expect(btn.className).toContain("aria-disabled:opacity-[.55]");
    expect(btn.className).toContain("aria-disabled:cursor-not-allowed");
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    await userEvent.tab();
    expect(document.activeElement).toBe(btn);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("native disabled still works and does not call onClick", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>
    );
    const btn = screen.getByRole("button", { name: "Save" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
    expect(btn.className).toContain("disabled:opacity-50");
  });
});

describe("Button icon without a name (AC-X6)", () => {
  it("flags size=icon with no aria-label or aria-labelledby", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Button size="icon">x</Button>);
    expect(err).toHaveBeenCalledTimes(1);
    expect(String(err.mock.calls[0][0])).toContain("aria-label");
  });

  it("flags icon-sm too", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Button size="icon-sm">x</Button>);
    expect(err).toHaveBeenCalledTimes(1);
  });

  it("is quiet with aria-label, aria-labelledby, or a named child under asChild", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <>
        <Button size="icon" aria-label="Close" />
        <span id="n">Close</span>
        <Button size="icon" aria-labelledby="n" />
        <Button size="icon" asChild>
          <a href="/x" aria-label="Open">
            o
          </a>
        </Button>
      </>
    );
    expect(err).not.toHaveBeenCalled();
  });

  it("is quiet with a title, or sr-only text in the children (the sidebar trigger)", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <>
        <Button size="icon" title="Close" />
        <Button size="icon">
          <svg aria-hidden="true" />
          <span className="sr-only">Toggle Sidebar</span>
        </Button>
        <Button size="icon-sm" asChild>
          <a href="/x">
            <span className="sr-only">Open</span>
          </a>
        </Button>
      </>
    );
    expect(err).not.toHaveBeenCalled();
  });

  it("does not flag text buttons", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Button>Save</Button>);
    expect(err).not.toHaveBeenCalled();
  });
});

describe("Button rendering", () => {
  it("renders a button, forwards the ref and the default type-less props", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(
      <Button ref={ref} variant="danger" data-testid="b">
        Delete
      </Button>
    );
    expect(ref.current?.tagName).toBe("BUTTON");
  });

  it("asChild renders the child element", () => {
    render(
      <Button asChild variant="outline">
        <a href="/help">Help</a>
      </Button>
    );
    const link = screen.getByRole("link", { name: "Help" });
    expect(link.className).toContain("no-underline");
  });

  it("uses the shared focus ring, not the old ring-offset one", () => {
    const c = buttonVariants();
    expect(c).toContain("focus-visible:outline-[3px]");
    expect(c).not.toContain("focus-visible:ring-offset-2");
  });
});
