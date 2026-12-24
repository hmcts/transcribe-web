import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Switch } from "@/components/ui/switch";
import { expectAccessibleNames } from "../a11y/structure";

function Controlled({ onChange }: { onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(false);
  return (
    <div>
      <Switch
        aria-label="Use my last template"
        checked={on}
        onCheckedChange={(v) => {
          setOn(v);
          onChange?.(v);
        }}
      />
      {/* the state as text, not colour or position alone */}
      <span>{on ? "On" : "Off"}</span>
    </div>
  );
}

describe("Switch (DIAAT-550a)", () => {
  it("is role=switch with aria-checked and a name", () => {
    const { container } = render(<Controlled />);
    const sw = screen.getByRole("switch", { name: "Use my last template" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.getAttribute("data-state")).toBe("unchecked");
    expectAccessibleNames(container);
  });

  it("toggles on click, Space and Enter", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Controlled onChange={onChange} />);
    const sw = screen.getByRole("switch");
    await user.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("On")).toBeTruthy();
    await user.keyboard(" ");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await user.keyboard("{Enter}");
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([true, false, true]);
  });

  it("a disabled switch does not change", async () => {
    const onChange = vi.fn();
    render(<Switch aria-label="x" disabled onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is a button of type=button so it never submits a form", () => {
    render(<Switch aria-label="x" />);
    expect(screen.getByRole("switch").getAttribute("type")).toBe("button");
  });

  it("the redesign size, border and success colour are set under .bn only", () => {
    render(<Switch aria-label="x" checked />);
    const sw = screen.getByRole("switch");
    expect(sw.className).toContain("[.bn_&]:[--sw-w:2.5rem]");
    expect(sw.className).toContain(
      "[.bn_&]:data-[state=checked]:bg-[color:var(--bn-success)]"
    );
    // flag off keeps the live size
    expect(sw.className).toContain("[--sw-w:2.75rem]");
    // the knob moves with the state, which is also the text alternative's job
    expect(sw.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(sw.firstElementChild?.className).toContain(
      "data-[state=checked]:translate-x-[var(--sw-shift)]"
    );
  });
});
