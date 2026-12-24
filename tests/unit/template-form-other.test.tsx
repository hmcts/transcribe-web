/**
 * DIAAT-526: a Choose one or Choose several question offering "Other": the judge
 * types their own answer, which is the answer itself (Choose one's text, or one more
 * entry in Choose several's). Questions without it are as before.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { TemplateForm } from "@/components/audio/dictation/template-form";
import {
  type AvailableTemplate,
  fittingValue,
  type TemplateFormField,
  type TemplateValues,
} from "@/lib/templates-api";

// Radix's select and checkbox measure themselves; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.scrollIntoView ??= () => undefined;

const LOCATION: TemplateFormField = {
  tag: "Location",
  label: "Hearing location",
  type: "dropdown",
  required: true,
  options: [
    { value: "Taylor House", label: "Taylor House" },
    { value: "Field House", label: "Field House" },
  ],
  other: true,
};

const SEEN: TemplateFormField = {
  tag: "Seen",
  label: "Documents seen",
  type: "multi_select",
  required: false,
  options: [{ value: "bundle", label: "Bundle" }],
  other: true,
};

function Harness({
  fields,
  start = {},
  changes,
  variant,
}: {
  fields: TemplateFormField[];
  variant?: "workspace";
  start?: TemplateValues;
  changes: (values: TemplateValues) => void;
}) {
  const [values, setValues] = useState<TemplateValues>(start);
  const template: AvailableTemplate = {
    id: "t1",
    name: "Decision",
    service: null,
    fields,
  };
  return (
    <TemplateForm
      templates={[template]}
      templateId="t1"
      onTemplateChange={() => undefined}
      values={values}
      onValuesChange={(v) => {
        setValues(v);
        changes(v);
      }}
      errors={{}}
      onClear={() => setValues({})}
      variant={variant}
    />
  );
}

/** The text of what describes an element (its error message). */
function describedBy(element: HTMLElement): string | undefined {
  const ids = element.getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(" ");
}

function renderForm(fields: TemplateFormField[], start?: TemplateValues) {
  const changes = vi.fn<(values: TemplateValues) => void>();
  render(<Harness fields={fields} start={start} changes={changes} />);
  const last = () => changes.mock.calls.at(-1)?.[0];
  return { last, user: userEvent.setup() };
}

describe("Other on Choose one (DIAAT-526)", () => {
  it("offers Other, and what the judge types is the answer", async () => {
    const { last, user } = renderForm([LOCATION]);
    expect(screen.queryByLabelText(/Your answer/)).toBeNull();

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Other" }));
    const own = screen.getByLabelText("Your answer for Hearing location");
    await user.type(own, "Hatton Cross");
    expect(last()).toEqual({ Location: "Hatton Cross" });

    // Typing an option's name keeps Other chosen.
    await user.clear(own);
    await user.type(own, "Field House");
    expect(screen.getByLabelText("Your answer for Hearing location")).toBe(own);
  });

  it("shows an answer of the judge's own as Other, and an option replaces it", async () => {
    const { last, user } = renderForm([LOCATION], { Location: "Hatton Cross" });
    expect(
      (screen.getByLabelText(/Your answer/) as HTMLInputElement).value
    ).toBe("Hatton Cross");

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Taylor House" }));
    expect(last()).toEqual({ Location: "Taylor House" });
    expect(screen.queryByLabelText(/Your answer/)).toBeNull();
  });

  it("keeps a restored answer of the judge's own as Other while it is edited", async () => {
    const { last, user } = renderForm([LOCATION], { Location: "Hatton Cross" });
    const own = screen.getByLabelText("Your answer for Hearing location");
    await user.clear(own);
    expect(screen.getByLabelText("Your answer for Hearing location")).toBe(own);
    await user.type(own, "Field House");
    expect(last()).toEqual({ Location: "Field House" });
    expect(screen.getByLabelText("Your answer for Hearing location")).toBe(own);
  });

  it("tells a screen reader the question's error on Your answer too", async () => {
    const template: AvailableTemplate = {
      id: "t1",
      name: "Decision",
      service: null,
      fields: [LOCATION],
    };
    const user = userEvent.setup();
    render(
      <TemplateForm
        templates={[template]}
        templateId="t1"
        onTemplateChange={() => undefined}
        values={{ Location: "" }}
        onValuesChange={() => undefined}
        errors={{ Location: "Hearing location is required" }}
        onClear={() => undefined}
      />
    );
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Other" }));
    const own = screen.getByLabelText("Your answer for Hearing location");
    expect(own.getAttribute("aria-invalid")).toBe("true");
    expect(describedBy(own)).toBe("Hearing location is required");
  });

  it("does not offer Other unless the admin set it", async () => {
    const { user } = renderForm([{ ...LOCATION, other: undefined }]);
    await user.click(screen.getByRole("combobox"));
    expect(screen.queryByRole("option", { name: "Other" })).toBeNull();
  });
});

describe("Other on the hearing workspace's Details tab (DIAAT-526, DIAAT-559)", () => {
  it("takes the judge's own answer to Choose one and Choose several", async () => {
    const changes = vi.fn<(values: TemplateValues) => void>();
    const user = userEvent.setup();
    render(
      <Harness
        fields={[LOCATION, SEEN]}
        changes={changes}
        variant="workspace"
      />
    );
    await user.click(
      screen.getByRole("combobox", { name: /Hearing location/ })
    );
    await user.click(screen.getByRole("option", { name: "Other" }));
    await user.type(
      screen.getByLabelText("Your answer for Hearing location"),
      "Hatton Cross"
    );
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    await user.type(
      screen.getByLabelText("Your answer for Documents seen"),
      "A letter"
    );
    expect(changes.mock.calls.at(-1)?.[0]).toEqual({
      Location: "Hatton Cross",
      Seen: ["A letter"],
    });
  });
});

describe("Other on Choose several (DIAAT-526)", () => {
  it("adds the judge's own answer after the options chosen", async () => {
    const { last, user } = renderForm([SEEN]);
    await user.click(screen.getByRole("checkbox", { name: "Bundle" }));
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    await user.type(
      screen.getByLabelText("Your answer for Documents seen"),
      "A letter"
    );
    expect(last()).toEqual({ Seen: ["bundle", "A letter"] });

    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    expect(last()).toEqual({ Seen: ["bundle"] });
    expect(screen.queryByLabelText(/Your answer/)).toBeNull();
  });

  it("does not tick an option whose value is typed on the way to the judge's own", async () => {
    const { last, user } = renderForm([SEEN]);
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    await user.type(
      screen.getByLabelText("Your answer for Documents seen"),
      "bundles"
    );
    expect(last()).toEqual({ Seen: ["bundles"] });
    expect(
      screen
        .getByRole("checkbox", { name: "Bundle" })
        .getAttribute("aria-checked")
    ).toBe("false");
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    expect(last()).toEqual({ Seen: [] });
  });

  it("keeps the judge's own answer when the option of that name is unticked", async () => {
    const { last, user } = renderForm([SEEN]);
    const bundle = screen.getByRole("checkbox", { name: "Bundle" });
    await user.click(bundle);
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    await user.type(
      screen.getByLabelText("Your answer for Documents seen"),
      "bundle"
    );
    expect(last()).toEqual({ Seen: ["bundle"] });

    await user.click(bundle);
    expect(last()).toEqual({ Seen: ["bundle"] });
    expect(bundle.getAttribute("aria-checked")).toBe("false");
    // Ticked again, it is the option's, once; unticking Other leaves it ticked.
    await user.click(bundle);
    expect(last()).toEqual({ Seen: ["bundle"] });
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    expect(last()).toEqual({ Seen: ["bundle"] });
    expect(bundle.getAttribute("aria-checked")).toBe("true");
  });

  it("tells a screen reader the question's error on Your answer too", () => {
    const template: AvailableTemplate = {
      id: "t1",
      name: "Decision",
      service: null,
      fields: [SEEN],
    };
    render(
      <TemplateForm
        templates={[template]}
        templateId="t1"
        onTemplateChange={() => undefined}
        values={{ Seen: ["A letter".repeat(30)] }}
        onValuesChange={() => undefined}
        errors={{ Seen: "Documents seen is too long" }}
        onClear={() => undefined}
      />
    );
    expect(
      describedBy(screen.getByLabelText("Your answer for Documents seen"))
    ).toBe("Documents seen is too long");
  });

  it("has no Other unless the admin set it", () => {
    renderForm([{ ...SEEN, other: undefined }]);
    expect(screen.queryByRole("checkbox", { name: "Other" })).toBeNull();
  });
});

describe("a sample answer kept for the preview (DIAAT-526)", () => {
  it("keeps the judge's own answer only while the question offers Other", () => {
    expect(fittingValue(LOCATION, "Hatton Cross")).toBe("Hatton Cross");
    expect(fittingValue({ ...LOCATION, other: false }, "Hatton Cross")).toBe(
      null
    );
    expect(fittingValue(SEEN, ["bundle", "A", "B"])).toEqual(["bundle", "A"]);
    expect(fittingValue({ ...SEEN, other: false }, ["bundle", "A"])).toEqual([
      "bundle",
    ]);
  });
});
