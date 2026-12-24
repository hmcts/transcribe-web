import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BareShell } from "@/components/shell/bare-shell";

// DIAAT-550b: the screens drawn before a context exists get the support footer under
// `redesign_shell` only; with the flag off they are unchanged.

let redesign = false;
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: () => redesign,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => <button type="button">Theme</button>,
}));
vi.mock("@/components/access/dev-persona-picker", () => ({
  DevPersonaPicker: () => null,
}));

beforeEach(() => {
  redesign = false;
});

describe("BareShell footer", () => {
  it("flag off: no footer", () => {
    render(
      <BareShell>
        <h1>Choose</h1>
      </BareShell>
    );
    expect(screen.queryByRole("contentinfo")).toBeNull();
  });

  it("flag on: the support footer follows the one main, and the feedback button stays out (no context)", () => {
    redesign = true;
    render(
      <BareShell>
        <h1>Choose</h1>
      </BareShell>
    );
    const main = screen.getByRole("main");
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(main.contains(footer)).toBe(false);
    expect(
      main.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Accessibility statement" })
    ).toBeNull();
  });
});
