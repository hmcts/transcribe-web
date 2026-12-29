import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

describe("Badge (DIAAT-550a)", () => {
  // Moved from the deleted second kit's badge test (DIAAT-550d): its two other cases are
  // the destructive variant below and the pass-through at the end.
  it("renders its text", () => {
    render(<Badge>COMPLETED</Badge>);
    expect(screen.getByText("COMPLETED")).toBeDefined();
  });

  it("keeps the four shadcn variants", () => {
    for (const v of [
      "default",
      "secondary",
      "destructive",
      "outline",
    ] as const) {
      expect(badgeVariants({ variant: v })).toContain("rounded-full");
    }
    expect(badgeVariants({ variant: "destructive" })).toContain(
      "bg-destructive"
    );
  });

  it.each([
    ["neutral", "bg-muted"],
    ["blue", "bg-[color:var(--bn-accent-soft,hsl(var(--muted)))]"],
    ["green", "bg-[color:var(--bn-success-soft,#dcfce7)]"],
    ["amber", "bg-[color:var(--bn-warning-soft,#fef9c3)]"],
    ["red", "bg-[color:var(--bn-danger-soft,hsl(var(--muted)))]"],
  ] as const)("%s is a soft tag with strong text", (variant, bg) => {
    const c = badgeVariants({ variant }).split(/\s+/);
    expect(c).toContain(bg);
    // A border is always there (forced colours, AC-X11).
    expect(c).toContain("border");
  });

  it("outline is transparent with a strong border", () => {
    const c = badgeVariants({ variant: "outline" });
    expect(c).toContain("bg-transparent");
    expect(c).toContain("--bn-border-strong");
  });

  it("is 22 px high with 12 px text, 560 weight and 8 px padding under the flag", () => {
    const c = badgeVariants().split(/\s+/);
    expect(c).toContain("text-xs");
    expect(c).toContain("py-0.5"); // 16 + 4 + 2 border = 22
    expect(c).toContain("[.bn_&]:[--badge-px:0.5rem]");
    expect(c).toContain("[.bn_&]:[--badge-fw:560]");
    expect(c).toContain("rounded-full");
  });

  it("a caller's padding or weight replaces the variable-driven one", () => {
    const c = cn(badgeVariants({ className: "px-1.5 py-0 font-medium gap-1" }));
    expect(c).not.toContain("px-[var(--badge-px)]");
    expect(c).not.toContain("font-[weight:var(--badge-fw)]");
    expect(c).not.toContain("gap-[var(--badge-gap)]");
    expect(c.split(" ")).toEqual(
      expect.arrayContaining(["px-1.5", "font-medium", "gap-1"])
    );
  });

  it("has no gap with the flag off unless it has a dot", () => {
    expect(badgeVariants()).toContain("[--badge-gap:0px]");
    expect(badgeVariants()).toContain("[.bn_&]:[--badge-gap:5px]");
    const { container } = render(<Badge dot>x</Badge>);
    expect((container.firstElementChild as HTMLElement).className).toContain(
      "[--badge-gap:5px]"
    );
    expect(
      (container.firstElementChild as HTMLElement).className
    ).not.toContain("[--badge-gap:0px]");
  });

  it("count is 18 px high with 11 px text", () => {
    const c = badgeVariants({ variant: "count" }).split(/\s+/);
    expect(c).toContain("h-[18px]");
    expect(c).toContain("text-[11px]");
  });

  it("carries the attributes the forced-colours border rule keys on", () => {
    render(<Badge>Draft</Badge>);
    const el = screen.getByText("Draft");
    expect(el.getAttribute("data-slot")).toBe("badge");
    expect(el.hasAttribute("data-bn-badge")).toBe(true);
  });

  it("renders a div by default and a span on request", () => {
    const { container, rerender } = render(<Badge>a</Badge>);
    expect(container.firstElementChild?.tagName).toBe("DIV");
    rerender(<Badge as="span">a</Badge>);
    expect(container.firstElementChild?.tagName).toBe("SPAN");
  });

  it("dot renders a 6 px aria-hidden dot in the text colour", () => {
    const { container } = render(<Badge dot>Ready</Badge>);
    const dot = container.querySelector('[data-slot="badge-dot"]');
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(dot?.className).toContain("size-1.5");
    expect(dot?.className).toContain("bg-current");
    expect(container.textContent).toBe("Ready");
  });

  it("has no dot unless asked", () => {
    const { container } = render(<Badge>Ready</Badge>);
    expect(container.querySelector('[data-slot="badge-dot"]')).toBeNull();
  });

  it("passes other props through", () => {
    render(
      <Badge aria-label="3 unread" data-testid="b">
        3
      </Badge>
    );
    expect(screen.getByTestId("b").getAttribute("aria-label")).toBe("3 unread");
  });
});
