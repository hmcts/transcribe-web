import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

describe("Card (DIAAT-550a)", () => {
  it("is radius 14 with the shadow-1 token under the flag, and the old look without", () => {
    const { container } = render(<Card />);
    const c = (container.firstElementChild as HTMLElement).className;
    expect(c).toContain("[.bn_&]:[--card-r:var(--bn-r-lg)]");
    expect(c).toContain("[.bn_&]:shadow-[var(--bn-shadow-1)]");
    expect(c).toContain("[--card-r:var(--radius)]");
    expect(c).toContain("border");
  });

  it("header, content and footer pad 20 px under the flag and 24 px without", () => {
    const { container } = render(
      <Card>
        <CardHeader />
        <CardContent />
        <CardFooter />
      </Card>
    );
    const parts = Array.from(container.firstElementChild?.children ?? []);
    expect(parts).toHaveLength(3);
    for (const p of parts) {
      expect(p.className).toContain("[--card-pad:1.5rem]");
      expect(p.className).toContain("[.bn_&]:[--card-pad:1.25rem]");
    }
  });

  it("pad adds 20 px to the card itself", () => {
    const { container } = render(<Card pad />);
    expect((container.firstElementChild as HTMLElement).className).toContain(
      "p-5"
    );
  });

  it("a caller's padding still replaces the variable-driven one", () => {
    const { container } = render(
      <CardContent className="p-2 pt-0">x</CardContent>
    );
    const c = (container.firstElementChild as HTMLElement).className;
    expect(c).not.toContain("p-[var(--card-pad)]");
    expect(c).toContain("p-2");
    expect(cn("p-[var(--card-pad)] pt-0", "p-4")).toBe("p-4");
  });
});

describe("Skeleton (DIAAT-550a)", () => {
  it("is aria-hidden", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("pulses only when motion is allowed", () => {
    const { container } = render(<Skeleton />);
    const c = (container.firstElementChild as HTMLElement).className.split(" ");
    expect(c).toContain("motion-safe:animate-pulse");
    expect(c).not.toContain("animate-pulse");
  });

  it("is a 14 px line, radius 6, on surface-3 under the flag", () => {
    const { container } = render(<Skeleton />);
    const c = (container.firstElementChild as HTMLElement).className;
    expect(c).toContain("[.bn_&]:[--skel-h:14px]");
    expect(c).toContain("[.bn_&]:[--skel-r:6px]");
    expect(c).toContain("[.bn_&]:[--skel-bg:var(--bn-surface-3)]");
  });

  it("keeps a caller's size, shape and colour", () => {
    const { container } = render(
      <Skeleton className="size-10 rounded-full bg-primary/10" />
    );
    const c = (container.firstElementChild as HTMLElement).className;
    expect(c).not.toContain("h-[var(--skel-h)]");
    expect(c).not.toContain("rounded-[var(--skel-r)]");
    expect(c).not.toContain("bg-[color:var(--skel-bg)]");
  });
});

describe("Kbd (DIAAT-550a)", () => {
  it("renders a kbd element with the text", () => {
    render(<Kbd>Ctrl K</Kbd>);
    expect(screen.getByText("Ctrl K").tagName).toBe("KBD");
  });

  it("can be hidden where aria-keyshortcuts carries the meaning", () => {
    render(<Kbd aria-hidden="true">K</Kbd>);
    expect(
      screen.getByText("K", { ignore: "" }).getAttribute("aria-hidden")
    ).toBe("true");
  });
});
