import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

describe("EmptyState (DIAAT-550a)", () => {
  it("shows a heading, text and one action", () => {
    render(
      <EmptyState
        icon={<svg data-testid="ic" />}
        title="No hearings yet"
        description="Start a recording to see it here."
        action={<Button>Start a recording</Button>}
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "No hearings yet" })
    ).toBeTruthy();
    expect(screen.getByText("Start a recording to see it here.")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("hides the icon tile from assistive technology and sizes it 52 px", () => {
    const { container } = render(
      <EmptyState icon={<svg />} title="Nothing here" />
    );
    const tile = container.querySelector('[data-slot="empty-state-icon"]');
    expect(tile?.getAttribute("aria-hidden")).toBe("true");
    expect(tile?.className).toContain("size-[52px]");
  });

  it("is centred with 56 x 24 padding", () => {
    const { container } = render(<EmptyState title="x" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("text-center");
    expect(root.className).toContain("py-14");
    expect(root.className).toContain("px-6");
  });

  it("heading level can follow the page outline", () => {
    render(<EmptyState title="Sub" headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3 })).toBeTruthy();
  });

  it("can be the page's h1, at 22 px (the Not found screen, P:3274)", () => {
    render(<EmptyState title="Gone" headingLevel={1} />);
    const heading = screen.getByRole("heading", { level: 1, name: "Gone" });
    expect(heading.className).toContain("text-[22px]");
  });

  it("works without an icon, text or action", () => {
    const { container } = render(<EmptyState title="Empty" />);
    expect(
      container.querySelector('[data-slot="empty-state-icon"]')
    ).toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });
});
