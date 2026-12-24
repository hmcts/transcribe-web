import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

describe("Field (DIAAT-550a, AC-X7)", () => {
  it("associates the label with the control through htmlFor and id", () => {
    const { container } = render(
      <Field label="Case reference">
        {(control) => <Input {...control} />}
      </Field>
    );
    const input = screen.getByLabelText("Case reference");
    expect(input.tagName).toBe("INPUT");
    expect(container.querySelector("label")?.getAttribute("for")).toBe(
      input.id
    );
    expectAccessibleNames(container);
    expectNoDuplicateIds(container);
  });

  it("takes a single element and gives it the id and the descriptions", () => {
    render(
      <Field label="Notes" hint="Anything useful">
        <Textarea />
      </Field>
    );
    const area = screen.getByLabelText("Notes");
    expect(area.tagName).toBe("TEXTAREA");
    const hint = screen.getByText("Anything useful");
    expect(area.getAttribute("aria-describedby")).toBe(hint.id);
  });

  it("two fields never share an id", () => {
    const { container } = render(
      <>
        <Field label="One">{(c) => <Input {...c} />}</Field>
        <Field label="Two">{(c) => <Input {...c} />}</Field>
      </>
    );
    expectNoDuplicateIds(container);
  });

  it("marks an optional field '(optional)' in the label and nothing else", () => {
    render(
      <>
        <Field label="Middle name" optional>
          {(c) => <Input {...c} />}
        </Field>
        <Field label="Surname">{(c) => <Input {...c} />}</Field>
      </>
    );
    expect(screen.getByLabelText("Middle name (optional)")).toBeTruthy();
    // required is the default and has no mark: no asterisk, no "(required)"
    const surname = screen.getByLabelText("Surname");
    expect(surname.closest("[data-slot=field]")?.textContent).toBe("Surname");
    expect(surname.hasAttribute("required")).toBe(false);
  });

  it("an error is a message with a hidden 'Error: ' prefix and an icon", () => {
    const { container } = render(
      <Field label="Case reference" error="Enter a case reference">
        {(c) => <Input {...c} />}
      </Field>
    );
    const message = container.querySelector("[data-slot=field-error]");
    expect(message?.textContent).toBe("Error: Enter a case reference");
    expect(message?.querySelector(".sr-only")?.textContent).toBe("Error: ");
    expect(message?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
    // not colour alone: the wrapper also has the 4 px bar and 12 px padding
    const wrapper = container.querySelector("[data-slot=field]");
    expect(wrapper?.getAttribute("data-invalid")).toBe("true");
    expect(wrapper?.className).toContain("border-l-4");
    expect(wrapper?.className).toContain("pl-3");
  });

  it("the control is aria-invalid and aria-describedby lists the error first, then the hint", () => {
    render(
      <Field label="Date" hint="For example 12 3 2026" error="Enter a date">
        {(c) => <Input {...c} />}
      </Field>
    );
    const input = screen.getByLabelText("Date");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[0])?.textContent).toContain(
      "Enter a date"
    );
    expect(document.getElementById(ids[1])?.textContent).toBe(
      "For example 12 3 2026"
    );
    // the error sits under the label and hint, above the control
    const order = [...(input.closest("[data-slot=field]")?.children ?? [])].map(
      (el) => el.tagName
    );
    expect(order).toEqual(["LABEL", "P", "P", "INPUT"]);
  });

  it("keeps the child's own aria-describedby after ours", () => {
    render(
      <Field label="Name" error="Enter a name">
        <Input aria-describedby="elsewhere" />
      </Field>
    );
    const input = screen.getByLabelText("Name");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);
    expect(input.getAttribute("aria-describedby")?.endsWith("elsewhere")).toBe(
      true
    );
  });

  it("without an error there is no aria-invalid and no error wrapper style", () => {
    const { container } = render(
      <Field label="Name" error="">
        {(c) => <Input {...c} />}
      </Field>
    );
    const input = screen.getByLabelText("Name");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    expect(container.querySelector("[data-slot=field-error]")).toBeNull();
    expect(
      container.querySelector("[data-slot=field]")?.className
    ).not.toContain("border-l-4");
  });

  it("a group is a fieldset with a legend and describes itself", () => {
    const { container } = render(
      <Field group label="Hearing type" error="Choose a type" id="type">
        <Checkbox aria-label="In person" />
      </Field>
    );
    const set = container.querySelector("fieldset");
    expect(set?.querySelector("legend")?.textContent).toBe("Hearing type");
    expect(set?.id).toBe("type");
    expect(set?.getAttribute("aria-describedby")).toBe("type-error");
    expect(screen.getByRole("group", { name: "Hearing type" })).toBeTruthy();
    expect(set?.textContent).toContain("Error: Choose a type");
  });
});
