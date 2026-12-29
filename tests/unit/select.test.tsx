import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** The select as it is on a form, where Radix adds its hidden native select. */
function form(onValueChange: (value: string) => void) {
  const { container } = render(
    <form>
      <Select value="Face to face" onValueChange={onValueChange}>
        <SelectTrigger aria-label="How it was heard">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Face to face">Face to face</SelectItem>
          <SelectItem value="On the papers">On the papers</SelectItem>
        </SelectContent>
      </Select>
    </form>
  );
  return container.querySelector("select") as HTMLSelectElement;
}

describe("Select", () => {
  it("does not report the hidden select's blank value as the person's choice", () => {
    const changed = vi.fn();
    const native = form(changed);
    native.append(new Option("", ""));
    fireEvent.change(native, { target: { value: "" } });
    expect(changed).not.toHaveBeenCalled();
  });

  it("reports a value that is an option", () => {
    const changed = vi.fn();
    const native = form(changed);
    native.append(new Option("On the papers", "On the papers"));
    fireEvent.change(native, { target: { value: "On the papers" } });
    expect(changed).toHaveBeenCalledWith("On the papers");
  });
});
