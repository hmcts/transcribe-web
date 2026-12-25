import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
import { sectionsOf } from "@/components/admin/templates/box-list";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import type {
  AdminTemplate,
  TemplateContentList,
  TemplateField,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-16: the Fields step. Two panes (the boxes of the Word file, the settings of
// the chosen one), the Save bar, and a save that sends exactly what the live editor sends.

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.jurisdictionAdministrator
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/templates/t1/fields",
  useParams: () => ({ templateId: "t1" }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));

const request = vi.mocked(apiClient.request);

// Radix Select (the live settings use it) needs DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {
      // No-op for jsdom.
    }
    unobserve() {
      // No-op for jsdom.
    }
    disconnect() {
      // No-op for jsdom.
    }
  }
);

const field = (
  tag: string,
  change: Partial<TemplateField> = {}
): TemplateField => ({
  tag,
  label: tag,
  type: "text",
  required: true,
  options: [],
  source: null,
  ...change,
});

const box = (key: string, count = 1) => ({
  key,
  label: key,
  kind: "text" as const,
  options: [],
  count,
});

const LISTS: TemplateContentList[] = [];

const TEMPLATE: AdminTemplate = {
  id: "t1",
  name: "Case directions",
  service: null,
  file_name: "Case directions.docx",
  stage: "draft",
  sign_off: null,
  boxes: [
    box("Reference", 2),
    box("Notes"),
    box("Party1Title"),
    box("Wording"),
    box("Summary"),
    box("Reasons"),
  ],
  fields: [
    field("Reference", { label: "Case reference" }),
    field("Notes", { label: "Notes for the file", required: false }),
    field("Party1Title", {
      label: "Appellant title",
      type: "dropdown",
      options: ["Claimant", "Respondent"],
    }),
    field("Wording", {
      label: "Wording",
      type: "written",
      required: false,
      rules: [{ field: "", answer: "", text: "Heard." }],
    }),
    field("Summary", {
      label: "Summary",
      type: "dictated",
      required: false,
    }),
    field("Reasons", { label: "Reasons", type: "dictated", required: false }),
  ],
  problems: [],
  version: "v1",
  shared_as_base: false,
};

/** What the fake API answers: the shape of `ApiResponse`, loosely. */
type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

/** A small fake of the API's template routes; `put` answers a save. */
function serve(
  template: AdminTemplate = TEMPLATE,
  put?: (body: Record<string, unknown>) => ApiAnswer | Promise<ApiAnswer>
) {
  let saved = template;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: [saved] };
      if (endpoint === "/admin/jurisdictions/IAC/content-lists")
        return { data: LISTS };
      if (
        endpoint === `/admin/jurisdictions/IAC/templates/${template.id}` &&
        method === "PUT"
      ) {
        const body = JSON.parse(String(options?.body));
        if (put) return put(body);
        saved = {
          ...saved,
          name: body.name,
          fields: body.fields,
          version: `v${Number(saved.version.slice(1)) + 1}`,
        };
        return { data: saved };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const puts = () =>
  request.mock.calls
    .filter(([, o]) => o?.method === "PUT")
    .map(([, o]) => JSON.parse(String(o?.body)));

/** The Fields page as Next nests it. */
async function open() {
  render(
    <>
      <LiveRegions />
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    </>
  );
  return screen.findByRole("heading", { level: 2, name: "Case reference" });
}

// The select button of a row: not its Move up / Move down buttons (templates-19), whose names
// also hold the box's label.
const row = (name: string | RegExp) =>
  within(
    screen.getByRole("heading", { name: "Boxes in the Word file" })
      .parentElement as HTMLElement
  ).getByRole("button", {
    name: (accessible) =>
      !accessible.startsWith("Move ") &&
      (typeof name === "string" ? accessible === name : name.test(accessible)),
  });
const typeSelect = () =>
  document.getElementById("te-type") as HTMLSelectElement;
const labelInput = () =>
  document.getElementById("te-label") as HTMLInputElement;
const relabel = (value: string) =>
  fireEvent.change(labelInput(), { target: { value } });
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const status = () => document.getElementById("sr-status")?.textContent ?? "";

beforeEach(() => {
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.info).mockClear();
  document.documentElement.style.scrollPaddingBottom = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the boxes list", () => {
  it("sorts the fields into questions, what BenchNotes fills in, and dictated sections", () => {
    const sections = sectionsOf(TEMPLATE.fields);
    expect(sections.questions[0].title).toBe("Questions");
    expect(sections.questions[0].fields.map((f) => f.tag)).toEqual([
      "Reference",
      "Notes",
      "Party1Title",
    ]);
    expect(sections.filled.fields.map((f) => f.tag)).toEqual(["Wording"]);
    expect(sections.dictated.fields.map((f) => f.tag)).toEqual([
      "Summary",
      "Reasons",
    ]);
  });

  it("lists the headings in order, each with its count, and the intro", async () => {
    serve();
    await open();
    const left = screen.getByRole("heading", {
      level: 2,
      name: "Boxes in the Word file",
    }).parentElement as HTMLElement;
    expect(
      within(left)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent)
    ).toEqual([
      "Questions3",
      "Filled in by BenchNotes1",
      "Dictated sections (Notes)2",
    ]);
    // Each section is one list of buttons.
    expect(within(left).getAllByRole("list")).toHaveLength(3);
    expect(
      screen.getByText(/Each box in the Word file is filled by one field\./)
        .textContent
    ).toBe(
      "Each box in the Word file is filled by one field. Questions are asked in the hearing’s Details, in this order and grouping. Dictated sections become the sections in Notes. BenchNotes fills the rest."
    );
  });

  it("shows each row's label, 'optional' for a question that is not required, and the type's label", async () => {
    serve();
    await open();
    expect(row(/Case reference/).textContent).toBe("Case referenceShort text");
    expect(row(/Notes for the file/).textContent).toBe(
      "Notes for the fileoptionalShort text"
    );
    expect(row(/Appellant title/).textContent).toBe(
      "Appellant titleChoose one"
    );
    // A box BenchNotes fills in is never "optional": the judge is not asked.
    expect(row(/Wording/).textContent).toBe("WordingText written here");
    expect(row(/Summary/).textContent).toBe("SummaryDictated section");
  });

  it("says when a group has no questions, and lists the boxes without a field apart (templates-31)", async () => {
    serve({
      ...TEMPLATE,
      boxes: [...TEMPLATE.boxes, box("Hearing")],
      fields: TEMPLATE.fields.filter((f) => f.type === "dictated"),
    });
    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByText("No questions in this group");
    // Not among the questions: in the section of their own, first.
    expect(screen.getByText("Boxes with no field yet")).toBeTruthy();
    expect(
      document.querySelector(
        "[data-slot='unset-boxes'] button[data-tag='Hearing']"
      )
    ).toBeTruthy();
  });

  it("marks the shown box with aria-current, and shows its settings", async () => {
    serve();
    await open();
    // The first box is shown to begin with.
    expect(row(/Case reference/).getAttribute("aria-current")).toBe("true");
    expect(row(/Notes for the file/).getAttribute("aria-current")).toBeNull();
  });
});

describe("selecting a box", () => {
  it("shows its settings, keeps focus on the row and says so politely", async () => {
    serve();
    await open();
    const notes = row(/Notes for the file/);
    notes.focus();
    fireEvent.click(notes);
    expect(notes.getAttribute("aria-current")).toBe("true");
    expect(row(/Case reference/).getAttribute("aria-current")).toBeNull();
    expect(document.activeElement).toBe(notes);
    expect(
      screen.getByRole("heading", { level: 2, name: "Notes for the file" })
    ).toBeTruthy();
    expect(screen.getByText("{{Notes}}")).toBeTruthy();
    await waitFor(() =>
      expect(status()).toBe("Settings for Notes for the file shown")
    );
    expect(
      document.getElementById("sr-status")?.getAttribute("aria-live")
    ).toBe("polite");
  });

  it("names the box, describes its type, and says how many places it has in the Word file", async () => {
    serve();
    await open();
    const pane = screen
      .getByRole("heading", { level: 2, name: "Case reference" })
      .closest("section") as HTMLElement;
    expect(pane.textContent).toContain("BOX IN THE WORD FILE · {{Reference}}");
    expect(pane.textContent).toContain("A short answer the judge types.");
    expect(pane.textContent).toContain(
      "Box Reference appears in 2 places in the Word file. Every place gets the same answer. Preview it"
    );
    expect(
      within(pane)
        .getByRole("link", { name: "Preview it" })
        .getAttribute("href")
    ).toBe("/admin/templates/t1/preview");

    fireEvent.click(row(/Notes for the file/));
    const next = screen
      .getByRole("heading", { level: 2, name: "Notes for the file" })
      .closest("section") as HTMLElement;
    expect(next.textContent).toContain(
      "Box Notes appears in 1 place in the Word file. Preview it"
    );
    expect(next.textContent).not.toContain("Every place");
  });

  it("calls the name input what it is for, by type", async () => {
    serve();
    await open();
    const nameLabel = () =>
      (document.querySelector('label[for="te-label"]') as HTMLElement)
        .textContent;
    expect(nameLabel()).toBe("Question judges see");
    fireEvent.click(row(/Wording/));
    expect(nameLabel()).toBe("Name (only admins see this)");
    fireEvent.click(row(/Summary/));
    expect(nameLabel()).toBe("Section name in Notes");
    // The label input is a real, labelled control.
    expect(screen.getByLabelText("Section name in Notes")).toBe(labelInput());
  });

  it("offers the 11 types in the two groups of the live editor", async () => {
    serve();
    await open();
    const select = typeSelect();
    expect(screen.getByLabelText("Field type")).toBe(select);
    const groups = [...select.querySelectorAll("optgroup")];
    expect(groups.map((g) => g.label)).toEqual([
      "Questions the judge answers",
      "Filled in by BenchNotes",
    ]);
    expect(
      [...select.querySelectorAll("option")].map((o) => o.textContent)
    ).toEqual([
      "Short text",
      "Long text",
      "Date",
      "Number",
      "Yes / No",
      "Choose one",
      "Choose several",
      "Text written here",
      "From a list",
      "Dictated section",
      "Same as another box",
    ]);
    expect(select.value).toBe("text");
  });

  it("shows only the settings that apply to the type", async () => {
    serve();
    await open();
    // A question: required and hide-title, plus its own (the judge's name for a short text).
    expect(screen.getByLabelText("Judges must answer this")).toBeTruthy();
    expect(
      screen.getByLabelText(/^Hide title on Hearing Details/)
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/Start with the signed-in judge’s name/)
    ).toBeTruthy();
    fireEvent.click(row(/Appellant title/));
    expect(screen.getByLabelText("Options")).toBeTruthy();
    expect(screen.queryByLabelText(/signed-in judge’s name/)).toBeNull();
    // A dictated section is not asked: no required, no hide-title.
    fireEvent.click(row(/Summary/));
    expect(screen.queryByLabelText("Judges must answer this")).toBeNull();
    expect(screen.queryByLabelText(/Hide title/)).toBeNull();
    expect(
      screen.getByText(/^Judges dictate this as the “.+” section in Notes\./)
    ).toBeTruthy();
  });
});

describe("changing the type", () => {
  it("keeps focus on the type control, redraws the pane and the row", async () => {
    serve();
    await open();
    const select = typeSelect();
    select.focus();
    fireEvent.change(select, { target: { value: "date" } });
    // The same element: it was not replaced, so it still has focus.
    expect(typeSelect()).toBe(select);
    expect(document.activeElement).toBe(select);
    expect(select.value).toBe("date");
    expect(screen.getByText("A date, checked as one.")).toBeTruthy();
    expect(row(/Case reference/).textContent).toContain("Date");
    expect(screen.queryByLabelText(/signed-in judge’s name/)).toBeNull();
  });

  it("seeds one empty paragraph for Text written here, and drops the old type's settings at save", async () => {
    serve();
    await open();
    // A short text with the judge's name ticked, then changed to Text written here.
    fireEvent.click(
      screen.getByLabelText(/Start with the signed-in judge’s name/)
    );
    fireEvent.change(typeSelect(), { target: { value: "written" } });
    const paragraph = screen.getByLabelText("Text of paragraph 1");
    expect((paragraph as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(paragraph, {
      target: { value: "Heard in {{Jurisdiction}}." },
    });
    // The judge is no longer asked.
    expect(row(/Case reference/).textContent).toBe(
      "Case referenceText written here"
    );

    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      tag: "Reference",
      type: "written",
      required: false,
      source: null,
      rules: [{ field: "", answer: "", text: "Heard in {{Jurisdiction}}." }],
    });
    // Kept in the working copy, dropped on the wire.
    expect(puts()[0].fields[0]).not.toHaveProperty("prefill");
  });
});

describe("the Save bar", () => {
  it("is drawn only while there are unsaved edits, with the one primary action", async () => {
    serve();
    await open();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    relabel("Case number");
    const bar = document.querySelector('[data-slot="save-bar"]') as HTMLElement;
    expect(bar.textContent).toBe(
      "Unsaved changes. Judges see them once you save and move this template to Test or Live.DiscardSave changes"
    );
    expect(within(bar).getAllByRole("button")).toHaveLength(2);
    // Changing it back is not an unsaved change.
    relabel("Case reference");
    expect(document.querySelector('[data-slot="save-bar"]')).toBeNull();
  });

  it("says only 'once you save' for a template that is already Test or Live", async () => {
    serve({ ...TEMPLATE, stage: "live" });
    await open();
    relabel("Case number");
    expect(
      (document.querySelector('[data-slot="save-bar"] p') as HTMLElement)
        .textContent
    ).toBe("Unsaved changes. Judges see them once you save.");
  });

  it("discards: restores the saved copy, says so, and puts focus back on the box", async () => {
    serve();
    await open();
    relabel("Case number");
    expect(
      screen.getByRole("heading", { level: 2, name: "Case number" })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    expect(labelInput().value).toBe("Case reference");
    expect(toast.info).toHaveBeenCalledWith("Changes discarded");
    expect(document.querySelector('[data-slot="save-bar"]')).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(row(/Case reference/))
    );
    expect(request.mock.calls.some(([, o]) => o?.method === "PUT")).toBe(false);
  });

  it("keeps the page's bottom scroll padding at least the bar's height while it is shown", async () => {
    serve();
    await open();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      height: 150,
    } as DOMRect);
    relabel("Case number");
    // The bar's height and some room, so a focused control is scrolled clear of it.
    const padding = document.documentElement.style.scrollPaddingBottom;
    expect(padding).toContain("166px");
    expect(padding).toContain("--dock-h");
    // Not measured (no layout): a safe default, never less than the bar's usual height.
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() =>
      expect(document.documentElement.style.scrollPaddingBottom).toBe("")
    );
  });
});

describe("the Save bar and a focused control", () => {
  it("scrolls the page past the bar when a control that takes focus is partly under it", async () => {
    serve();
    await open();
    relabel("Case number");
    const bar = document.querySelector('[data-slot="save-bar"]') as HTMLElement;
    const input = labelInput();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        // The bar covers the bottom 120 px of a 600 px window; the input's lower part is under it.
        if (this === bar)
          return { top: 480, bottom: 600, height: 120 } as DOMRect;
        if (this === input)
          return { top: 440, bottom: 500, height: 60 } as DOMRect;
        return { top: 0, bottom: 0, height: 0 } as DOMRect;
      }
    );
    const scrollBy = vi
      .spyOn(window, "scrollBy")
      .mockImplementation(() => undefined);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    input.focus();
    // Up by what covers it, and a little room.
    await waitFor(() =>
      expect(scrollBy).toHaveBeenCalledWith({ top: 28, behavior: "instant" })
    );
    // A control clear of the bar, or in it, is left alone.
    scrollBy.mockClear();
    (document.querySelector("#te-type") as HTMLElement).focus();
    (screen.getByRole("button", { name: "Discard" }) as HTMLElement).focus();
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

describe("saving", () => {
  it("sends the same body as the live editor for the same edits, and applies the API's copy", async () => {
    // The live editor, given the same template and the same two edits.
    serve();
    const live = render(<TemplatesEditor code="IAC" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Case directions" })
    );
    const region = await screen.findByRole("region", {
      name: "Fields of Case directions",
    });
    fireEvent.change(within(region).getByLabelText("Label of box Reference"), {
      target: { value: "Case number" },
    });
    fireEvent.change(
      within(region).getByLabelText("Options for Appellant title"),
      {
        target: { value: "Claimant\n  \nRespondent\nIntervenor" },
      }
    );
    fireEvent.click(within(region).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const liveBody = puts()[0];
    live.unmount();
    cleanup();

    // The new step.
    request.mockClear();
    serve();
    await open();
    relabel("Case number");
    fireEvent.click(row(/Appellant title/));
    fireEvent.change(screen.getByLabelText("Options"), {
      target: { value: "Claimant\n  \nRespondent\nIntervenor" },
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const body = puts()[0];

    expect(Object.keys(body)).toEqual(Object.keys(liveBody));
    expect(body).toEqual(liveBody);
    expect(body).toMatchObject({
      name: "Case directions",
      service: null,
      stage: "draft",
      shared_as_base: false,
      version: "v1",
    });
    expect(body.fields[0]).toMatchObject({
      tag: "Reference",
      label: "Case number",
    });
    expect(body.fields[2].options).toEqual([
      "Claimant",
      "Respondent",
      "Intervenor",
    ]);

    // Toast, and the editor applies the API's copy (version moves on, edits are no longer unsaved).
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved Case directions")
    );
    await waitFor(() =>
      expect(document.querySelector('[data-slot="save-bar"]')).toBeNull()
    );
    // The relabelled box is in the list, and the one being edited is still shown.
    expect(row(/Case number/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Appellant title" })
    ).toBeTruthy();
  });

  it("keeps the chosen box through a save, with focus on it", async () => {
    serve();
    await open();
    fireEvent.click(row(/Notes for the file/));
    relabel("Notes for the judge");
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved Case directions")
    );
    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Notes for the judge",
    });
    expect(heading).toBeTruthy();
    expect(row(/Notes for the judge/).getAttribute("aria-current")).toBe(
      "true"
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(row(/Notes for the judge/))
    );
  });

  it("allows no edits while a save is under way", async () => {
    let finish: (value: ApiAnswer) => void = () => undefined;
    serve(
      TEMPLATE,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    await open();
    relabel("Case number");
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const fieldset = labelInput().closest("fieldset") as HTMLFieldSetElement;
    expect(fieldset.disabled).toBe(true);
    expect(fieldset.getAttribute("aria-busy")).toBe("true");
    expect(labelInput().matches(":disabled")).toBe(true);
    // Save is aria-disabled, not disabled: it keeps focus, and a press does nothing.
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    // A second press sends nothing.
    fireEvent.click(saveButton());
    expect(puts()).toHaveLength(1);
    await act(async () => {
      finish({ data: { ...TEMPLATE, name: "Case directions", version: "v2" } });
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(labelInput().matches(":disabled")).toBe(false);
  });

  it("keeps the API's problems for the summary when a save is refused, and saves nothing", async () => {
    serve(TEMPLATE, () => ({
      error: "The template cannot be saved yet.",
      problems: ["Box “Hearing” needs a field", "Box “Room” needs a question"],
      status: 400,
    }));
    await open();
    relabel("Case number");
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The template cannot be saved yet: see what is missing."
      )
    );
    // The edits and the bar are still there: nothing was applied.
    expect(labelInput().value).toBe("Case number");
    expect(saveButton()).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    // The problems are kept, and shown, as links (templates-31).
    const region = screen.getByRole("region", {
      name: "2 things to fix before this can be tested or go live",
    });
    expect(
      within(region)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["Box “Hearing” needs a field", "Box “Room” needs a question"]);
    // The region is not a live one: nothing is announced for it.
    expect(region.getAttribute("role")).toBe("region");
    expect(region.getAttribute("aria-live")).toBeNull();
  });

  it("shows the API's own words when the template was changed meanwhile (409)", async () => {
    serve(TEMPLATE, () => ({
      error: "The template was changed meanwhile. Reload it and try again.",
      status: 409,
    }));
    await open();
    relabel("Case number");
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The template was changed meanwhile. Reload it and try again."
      )
    );
    // Not a problems list: nothing but the toast, and the edits stay.
    expect(screen.queryByRole("region", { name: /to fix/ })).toBeNull();
    expect(labelInput().value).toBe("Case number");
  });

  it("does not send shared_as_base to an API that has no sharing", async () => {
    const { shared_as_base: _gone, ...before } = TEMPLATE;
    serve(before);
    await open();
    relabel("Case number");
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).not.toHaveProperty("shared_as_base");
  });

  it("edits the options of a box tagged like one of Object's own properties", async () => {
    serve({
      ...TEMPLATE,
      boxes: [...TEMPLATE.boxes, box("constructor")],
      fields: [
        ...TEMPLATE.fields,
        field("constructor", {
          label: "Constructor",
          type: "dropdown",
          options: ["One"],
        }),
      ],
    });
    await open();
    fireEvent.click(row(/Constructor/));
    const options = screen.getByLabelText("Options") as HTMLTextAreaElement;
    expect(options.value).toBe("One");
    fireEvent.change(options, { target: { value: "One\nTwo" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const saved = puts()[0].fields.find(
      (f: TemplateField) => f.tag === "constructor"
    );
    expect(saved.options).toEqual(["One", "Two"]);
  });
});

describe("leaving with unsaved edits", () => {
  it("warns before the tab closes, only while there are unsaved edits", async () => {
    serve();
    await open();
    const closing = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(false);
    relabel("Case number");
    expect(closing()).toBe(true);
  });
});
