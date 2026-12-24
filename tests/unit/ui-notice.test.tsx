import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { Notice, type NoticeVariant } from "@/components/ui/notice";

describe("Notice (DIAAT-550a)", () => {
  it.each([
    ["red", "alert"],
    ["amber", "status"],
    ["blue", "status"],
  ] as const)("%s is role=%s", (variant, role) => {
    render(<Notice variant={variant}>Text</Notice>);
    expect(screen.getByRole(role).textContent).toContain("Text");
  });

  it("neutral has no live role", () => {
    const { container } = render(<Notice>Plain</Notice>);
    expect(container.firstElementChild?.hasAttribute("role")).toBe(false);
  });

  it("a caller can keep another role (the other-tab banner stays an alert)", () => {
    render(
      <Notice variant="amber" role="alert">
        Changes are not being saved
      </Notice>
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    "neutral",
    "blue",
    "amber",
    "red",
  ] as NoticeVariant[])("%s always has an aria-hidden icon, so colour is not the only cue", (variant) => {
    const { container } = render(<Notice variant={variant}>Text</Notice>);
    const icon = container.querySelector('[data-slot="notice-icon"]');
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.querySelector("svg")).not.toBeNull();
  });

  it("can take another icon or none", () => {
    const { container, rerender } = render(
      <Notice icon={<svg data-testid="mine" />}>Text</Notice>
    );
    expect(container.querySelector('[data-testid="mine"]')).not.toBeNull();
    rerender(<Notice icon={null}>Text</Notice>);
    expect(container.querySelector('[data-slot="notice-icon"]')).toBeNull();
  });

  it("puts a bold first sentence before the text", () => {
    render(
      <Notice variant="red" title="You have been signed out.">
        Your transcript is not being saved.
      </Notice>
    );
    const alert = screen.getByRole("alert");
    expect(alert.querySelector("b")?.textContent).toContain(
      "You have been signed out."
    );
    expect(alert.textContent).toContain(
      "You have been signed out. Your transcript is not being saved."
    );
  });

  it("shows actions after the text", () => {
    render(
      <Notice variant="amber" actions={<Button>Reload this tab</Button>}>
        Changed in another tab
      </Notice>
    );
    expect(
      screen.getByRole("button", { name: "Reload this tab" })
    ).toBeTruthy();
  });

  it("uses soft token pairs for each variant", () => {
    const cls = (v: NoticeVariant) => {
      const { container, unmount } = render(<Notice variant={v}>t</Notice>);
      const c = (container.firstElementChild as HTMLElement).className;
      unmount();
      return c;
    };
    expect(cls("amber")).toContain("--bn-warning-soft");
    expect(cls("amber")).toContain("--bn-warning");
    expect(cls("blue")).toContain("--bn-accent-soft");
    expect(cls("red")).toContain("--bn-danger-soft");
    expect(cls("red")).toContain("--bn-danger");
  });
});
