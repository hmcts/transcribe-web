/**
 * DIAAT-541, decision-13b: the question control of the Details form was moved out of
 * `template-form.tsx` into `template-field-input.tsx` with no change of behaviour. This test holds
 * the markup of every type of question, in both variants of the form, to the snapshot taken before the
 * move (`__snapshots__/template-field-input-parity.test.tsx.snap`). A change to that file is a change
 * of what Details draws: it needs a reason, not an `-u`.
 */
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TemplateForm } from "@/components/audio/dictation/template-form";
import type {
  AvailableTemplate,
  TemplateFormField,
  TemplateValues,
} from "@/lib/templates-api";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];

const FIELDS: TemplateFormField[] = [
  {
    tag: "Ref",
    label: "Case number",
    type: "text",
    required: true,
    options: [],
  },
  {
    tag: "Judge",
    label: "Judge",
    type: "text",
    required: false,
    options: [],
    prefill: "judge_name",
  },
  {
    tag: "Amount",
    label: "Amount",
    type: "number",
    required: false,
    options: [],
  },
  {
    tag: "Hearing",
    label: "Hearing date",
    type: "date",
    required: true,
    options: [],
  },
  {
    tag: "Party",
    label: "First party is the",
    type: "dropdown",
    required: true,
    options: OPTIONS,
  },
  {
    tag: "Costs",
    label: "Costs",
    type: "long_text",
    required: false,
    options: [],
  },
  {
    tag: "Agreed",
    label: "Agreed",
    type: "yes_no",
    required: false,
    options: [],
  },
  {
    tag: "Pick",
    label: "Pick some",
    type: "multi_select",
    required: true,
    options: OPTIONS,
  },
  {
    tag: "Issues",
    label: "Legal issues",
    type: "legal_issues",
    required: false,
    options: OPTIONS,
  },
  {
    tag: "Quiet",
    label: "Hidden title",
    type: "text",
    required: false,
    options: [],
    hide_label: true,
  },
];

const TEMPLATE: AvailableTemplate = {
  id: "t1",
  name: "Judgment",
  service: null,
  fields: FIELDS,
};

const VALUES: TemplateValues = {
  Ref: "ABC/123",
  Amount: "12.50",
  Hearing: "not a date",
  Party: "b",
  Costs: "Line one\nLine two",
  Agreed: true,
  Pick: ["a"],
  Issues: ["b"],
};

function html(
  variant: "legacy" | "workspace",
  values: TemplateValues,
  errors: Record<string, string>
): string {
  const { container } = render(
    <TemplateForm
      variant={variant}
      templates={[TEMPLATE]}
      templateId="t1"
      onTemplateChange={() => undefined}
      values={values}
      onValuesChange={() => undefined}
      errors={errors}
      onClear={() => undefined}
      judgeName="Judge Example"
      yourDetailsHref="/your-details"
      caseReference={variant === "workspace" ? "REF-1" : null}
    />
  );
  return container.innerHTML;
}

describe("the question control (parity with before the extraction)", () => {
  for (const variant of ["legacy", "workspace"] as const) {
    it(`draws every type of question unchanged, ${variant}, empty`, () => {
      expect(html(variant, {}, {})).toMatchSnapshot();
    });
    it(`draws every type of question unchanged, ${variant}, answered`, () => {
      expect(html(variant, VALUES, {})).toMatchSnapshot();
    });
    it(`draws every type of question unchanged, ${variant}, with problems`, () => {
      expect(
        html(
          variant,
          {},
          {
            Ref: "Case number is required",
            Hearing: "Enter Hearing date as DD/MM/YYYY",
            Party: "First party is the is required",
            Pick: "Pick some is required",
            Agreed: "Agreed is required",
          }
        )
      ).toMatchSnapshot();
    });
  }
});
