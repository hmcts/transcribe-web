import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Segmented } from "@/components/ui/segmented";
import { expectAccessibleNames } from "../a11y/structure";

const OPTIONS = [
  { value: "all", label: "All", count: 12 },
  { value: "draft", label: "Draft", count: 3 },
  { value: "done", label: "Done" },
] as const;

function Controlled({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState<string>("all");
  return (
    <Segmented
      aria-label="Show hearings"
      options={OPTIONS}
      value={value}
      onValueChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}

describe("Segmented (DIAAT-550a)", () => {
  it("is a named group of buttons with aria-pressed", () => {
    const { container } = render(<Controlled />);
    expect(screen.getByRole("group", { name: "Show hearings" })).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    expectAccessibleNames(container);
  });

  it("the count is part of the button's name, so it is not lost to a screen reader", () => {
    render(<Controlled />);
    expect(screen.getByRole("button", { name: /^Draft\s*3$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("pressing moves the pressed state and reports the value", async () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /Draft/ }));
    expect(onChange).toHaveBeenCalledWith("draft");
    expect(
      screen.getByRole("button", { name: /Draft/ }).getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: /All/ }).getAttribute("aria-pressed")
    ).toBe("false");
  });

  it("every button is a Tab stop and Enter or Space presses it", async () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getAllByRole("button")[0]);
    await user.tab();
    expect(document.activeElement).toBe(screen.getAllByRole("button")[1]);
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("draft");
    await user.tab();
    await user.keyboard(" ");
    expect(onChange).toHaveBeenLastCalledWith("done");
  });

  it("buttons are type=button so a form is not submitted", () => {
    render(<Controlled />);
    for (const b of screen.getAllByRole("button")) {
      expect(b.getAttribute("type")).toBe("button");
    }
  });

  it("the pressed one is raised by a border, not by colour alone (forced colours)", () => {
    render(<Controlled />);
    const [on, off] = screen.getAllByRole("button");
    expect(on.className).toContain("aria-pressed:border-");
    expect(on.className).toContain("aria-pressed:shadow-");
    expect(off.className).toContain("border-transparent");
  });

  it("forced colours: the global rule outlines [aria-pressed=true] under .bn", () => {
    const css = readFileSync(
      path.join(process.cwd(), "app/bn-tokens.css"),
      "utf8"
    );
    const block = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(block).toMatch(
      /\.bn \[aria-pressed="true"\][^{]*\{[^}]*outline:[^}]*Highlight/
    );
  });
});
