import { describe, expect, it } from "vitest";
import { buttonVariants } from "@/components/ui/button";

/**
 * BD-shell-5-5: with the redesign flag on, `.bn a` underlines links in the base layer. A
 * Button rendered `asChild` as an anchor must not pick that up, so the five filled and
 * neutral variants carry `no-underline`. The `link` variant must NOT: it looks like a link,
 * so it keeps the resting underline (WCAG 1.4.1).
 */
describe("buttonVariants underline (BD-shell-5-5)", () => {
  it.each([
    "default",
    "destructive",
    "outline",
    "secondary",
    "ghost",
  ] as const)("%s carries no-underline", (variant) => {
    expect(buttonVariants({ variant }).split(" ")).toContain("no-underline");
  });

  it("link does not carry no-underline", () => {
    expect(buttonVariants({ variant: "link" }).split(" ")).not.toContain(
      "no-underline"
    );
  });

  it("the default variant carries no-underline when none is passed", () => {
    expect(buttonVariants().split(" ")).toContain("no-underline");
  });
});
