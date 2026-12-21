/**
 * Every question on the Hearing Details form (and the admin's sample of it) shows its
 * title. Titles could once be hidden (DIAAT-438); that was removed, so a field an older
 * API still sends with `hide_label` shows its title too.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TemplateForm } from "@/components/audio/dictation/template-form";
import type { AvailableTemplate, TemplateFormField } from "@/lib/templates-api";

// Radix's radio group and checkbox measure themselves; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const FIELDS: TemplateFormField[] = [
  {
    tag: "Reference",
    label: "Case number",
    type: "text",
    required: true,
    options: [],
  },
  {
    tag: "Party1Title",
    label: "First party is the",
    type: "dropdown",
    required: true,
    options: [{ value: "Claimant", label: "Claimant" }],
  },
  {
    tag: "Agreed",
    label: "Agreed",
    type: "yes_no",
    required: false,
    options: [],
  },
  {
    tag: "Issues",
    label: "Legal issues",
    type: "legal_issues",
    required: false,
    options: [{ value: "unfair", label: "Unfair dismissal" }],
  },
];

function form(fields: TemplateFormField[]) {
  const template: AvailableTemplate = {
    id: "t1",
    name: "Judgment",
    service: null,
    fields,
  };
  const onValuesChange = vi.fn();
  render(
    <TemplateForm
      templates={[template]}
      templateId="t1"
      onTemplateChange={() => undefined}
      values={{}}
      onValuesChange={onValuesChange}
      errors={{}}
      onClear={() => undefined}
    />
  );
  return onValuesChange;
}

/** Whether a title is on screen: an sr-only one is read out but not shown. */
function shown(title: string): boolean {
  const element = screen.getByText(title);
  return !element.closest(".sr-only");
}

describe("a question's title", () => {
  it("is shown, and the question is asked and editable", async () => {
    const onValuesChange = form(FIELDS);

    for (const title of FIELDS.map((f) => f.label)) {
      expect(shown(title)).toBe(true);
    }
    const reference = screen.getByRole("textbox", { name: /Case number/ });
    screen.getByRole("combobox", { name: /First party is the/ });
    screen.getByRole("group", { name: /Agreed/ });
    screen.getByRole("group", { name: /Legal issues/ });
    await userEvent.setup().type(reference, "1");
    expect(onValuesChange).toHaveBeenLastCalledWith({ Reference: "1" });
  });

  it("is shown even when an older API still sends hide_label", () => {
    form(FIELDS.map((f) => ({ ...f, hide_label: true }) as TemplateFormField));
    for (const title of FIELDS.map((f) => f.label)) {
      expect(shown(title)).toBe(true);
    }
  });
});
