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
import { SaveBar } from "@/components/admin/templates/save-bar";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  boxesWithoutField,
  controlTargetOf,
  labelFromTag,
  newFieldFor,
  problemLinksOf,
  proposalHint,
} from "@/lib/template-problems";
import { askForFieldsSummaryFocus } from "@/lib/template-upload";
import type {
  AdminTemplate,
  TemplateBox,
  TemplateContentList,
  TemplateField,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-31: the problems summary (a link per problem that focuses the control that
// fixes it), the boxes with no field yet and Create field, and the Save bar that keeps focus.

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

const box = (key: string, change: Partial<TemplateBox> = {}): TemplateBox => ({
  key,
  label: key,
  kind: "text",
  options: [],
  count: 1,
  ...change,
});

const LISTS: TemplateContentList[] = [
  {
    id: "frameworks",
    name: "Legal frameworks",
    parts: [
      {
        id: "content",
        name: "Content",
        tag: "LegalFrameworkContent",
        kind: "long_text",
      },
    ],
    items: [{ id: "i1", title: "Asylum", retired: false }],
  },
];

const FIELDS: TemplateField[] = [
  field("Reference", { label: "Case reference" }),
  field("Venue", { label: "Venue", type: "dropdown", options: [] }),
  field("Frameworks", {
    label: "Frameworks",
    type: "dropdown",
    content_list: "frameworks",
  }),
  field("Printed", { label: "Printed", type: "from_list", required: false }),
  field("Copy", { label: "Copy", type: "same_as", required: false }),
  field("Wording", {
    label: "Wording",
    type: "written",
    required: false,
    rules: [
      { field: "", answer: "", text: "One." },
      { field: "", answer: "", text: "" },
    ],
  }),
];

const BOXES = [
  ...FIELDS.map((f) => box(f.tag)),
  box("Costs", { count: 2 }),
  box("HearingDate", { kind: "date" }),
];

const PROPOSALS: Record<string, TemplateField> = {
  Costs: field("Costs", {
    label: "Costs",
    type: "from_list",
    required: false,
    content_list: "frameworks",
    part: "content",
    question: "",
  }),
  HearingDate: field("HearingDate", { label: "Hearing date", type: "date" }),
};

const ITEMS = [
  {
    tag: "Reference",
    setting: "label",
    message: "Box “Reference” needs a name",
  },
  { tag: "Venue", setting: "options", message: "Box “Venue” needs options" },
  {
    tag: "Frameworks",
    setting: "list",
    message: "Box “Frameworks” has a list that is gone",
  },
  {
    tag: "Printed",
    setting: "question",
    message: "Box “Printed” needs a question",
  },
  {
    tag: "Copy",
    setting: "same_as",
    message: "Box “Copy” needs a box to copy",
  },
  {
    tag: "Wording",
    setting: "rule",
    index: 2,
    message: "Paragraph 2 of “Wording” is empty",
  },
  { tag: "Costs", setting: "field", message: "Box “Costs” has no field yet" },
  {
    tag: null,
    setting: "dictated",
    message: "The template has no dictated section",
  },
];

const TEMPLATE: AdminTemplate = {
  id: "t1",
  name: "Case directions",
  service: null,
  file_name: "Case directions.docx",
  stage: "draft",
  sign_off: null,
  boxes: BOXES,
  fields: FIELDS,
  problems: ITEMS.map((i) => i.message),
  problem_items: ITEMS,
  proposals: PROPOSALS,
  version: "v1",
  shared_as_base: false,
};

type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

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
        saved = { ...saved, fields: body.fields, version: "v2" };
        return { data: saved };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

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
  return screen.findByRole("region", { name: /to fix/ });
}

const link = (name: string | RegExp) => screen.getByRole("link", { name });
const boxRow = (key: string) =>
  document.querySelector<HTMLButtonElement>(
    `button[data-tag="${key}"]:not([data-move])`
  ) as HTMLButtonElement;
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const status = () => document.getElementById("sr-status")?.textContent ?? "";

beforeEach(() => {
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  document.documentElement.style.scrollPaddingBottom = "";
  document.title = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what the summary lists", () => {
  it("takes the API's problem_items in order, else a refusal's messages matched to them, else problems", () => {
    expect(
      problemLinksOf(TEMPLATE, null).map((p) => [p.setting, p.tag])
    ).toEqual(ITEMS.map((i) => [i.setting, i.tag]));
    // A refused save answers with messages: each finds its setting by its words.
    expect(
      problemLinksOf(TEMPLATE, [ITEMS[1].message, "Something new"])
    ).toEqual([
      expect.objectContaining({ setting: "options", tag: "Venue" }),
      { message: "Something new", tag: null, setting: "other" },
    ]);
    // An API from before problem_items.
    const { problem_items: _gone, ...before } = TEMPLATE;
    expect(problemLinksOf({ ...before, problems: ["a"] }, null)).toEqual([
      { message: "a", tag: null, setting: "other" },
    ]);
    expect(problemLinksOf({ ...TEMPLATE, problem_items: [] }, null)).toEqual(
      []
    );
  });

  it("names the control of each setting, falling back to the label and the type", () => {
    const target = (
      setting: string,
      tag: string | null = "Venue",
      index?: number
    ) => controlTargetOf({ message: "m", tag, setting, index }, FIELDS);
    expect(target("label").ids).toEqual(["te-label", "te-type"]);
    expect(target("options").ids[0]).toBe("te-options");
    expect(target("list").ids[0]).toBe("te-list");
    expect(target("question").ids[0]).toBe("te-question");
    expect(target("same_as").ids[0]).toBe("te-sameAs");
    expect(target("rule", "Wording", 2).ids[0]).toBe("te-rule1");
    expect(target("field", "Costs").ids[0]).toBe("te-newtype");
    expect(target("something else").ids).toEqual(["te-label", "te-type"]);
    // About the template: the Field type of the first box that could be a dictated section.
    expect(target("dictated", null)).toEqual({
      tag: "Reference",
      ids: ["te-type"],
    });
    expect(
      controlTargetOf({ message: "m", tag: null, setting: "dictated" }, [
        field("Q", { type: "dropdown" }),
      ]).ids
    ).toEqual(["@box-list"]);
  });
});

describe("the summary", () => {
  it("is a region with a link per problem, in order, and no live region", async () => {
    serve();
    const region = await open();
    expect(region.getAttribute("aria-live")).toBeNull();
    expect(
      within(region).getByRole("heading", {
        name: "8 things to fix before this can be tested or go live",
      })
    ).toBeTruthy();
    expect(
      within(region)
        .getAllByRole("link")
        .map((a) => a.textContent)
    ).toEqual(ITEMS.map((i) => i.message));
    // Nothing is announced and nothing takes focus on load.
    expect(status()).toBe("");
    expect(region.contains(document.activeElement)).toBe(false);
    expect(document.title).not.toMatch(/^Error:/);
  });

  it("is not drawn when there are no problems", async () => {
    serve({ ...TEMPLATE, problem_items: [], problems: [] });
    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    expect(screen.queryByRole("region", { name: /to fix/ })).toBeNull();
  });

  it.each([
    ["Box “Reference” needs a name", "te-label"],
    ["Box “Venue” needs options", "te-options"],
    ["Box “Frameworks” has a list that is gone", "te-list"],
    ["Box “Printed” needs a question", "te-question"],
    ["Box “Copy” needs a box to copy", "te-sameAs"],
    ["Paragraph 2 of “Wording” is empty", "te-rule1"],
    ["Box “Costs” has no field yet", "te-newtype"],
    ["The template has no dictated section", "te-type"],
  ])("the link for “%s” focuses #%s", async (message, id) => {
    serve();
    await open();
    fireEvent.click(link(message));
    await waitFor(() => expect(document.activeElement).toBe(byId(id)));
  });

  it("selects the box of the problem before focusing its control", async () => {
    serve();
    await open();
    fireEvent.click(link("Box “Venue” needs options"));
    await waitFor(() =>
      expect(boxRow("Venue").getAttribute("aria-current")).toBe("true")
    );
    expect(document.activeElement).toBe(byId("te-options"));
  });

  it("falls back to the name, then the type, for a control the box does not have", async () => {
    // "options" is not a setting of a short text box.
    serve({
      ...TEMPLATE,
      problem_items: [
        {
          tag: "Reference",
          setting: "options",
          message: "Box “Reference” has no options",
        },
      ],
    });
    await open();
    fireEvent.click(link("Box “Reference” has no options"));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
  });

  it("goes to the list of boxes for a template-level problem when no box could be dictated", async () => {
    serve({
      ...TEMPLATE,
      boxes: [box("Venue")],
      fields: [FIELDS[1]],
      problem_items: [ITEMS[7]],
      proposals: {},
    });
    await open();
    fireEvent.click(link(ITEMS[7].message));
    await waitFor(() => expect(document.activeElement).toBe(boxRow("Venue")));
  });

  it("after a refused save takes focus, titles the page 'Error:' and keeps the edits", async () => {
    serve({ ...TEMPLATE, problem_items: [], problems: [] }, () => ({
      error: "The template cannot be saved yet.",
      problems: [ITEMS[1].message],
      status: 400,
    }));
    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    fireEvent.change(byId("te-label"), { target: { value: "Case number" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const region = await screen.findByRole("region", { name: /to fix/ });
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(document.title).toBe("Error: Case directions – Fields – BenchNotes");
    expect(byId("te-label")).toBeTruthy();
    // The refusal had only messages: the setting is found from the saved copy's items (none
    // here), so the link falls back to the name.
    fireEvent.click(within(region).getByRole("link"));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
  });

  it("takes focus on arriving after an upload that left problems, once", async () => {
    serve();
    askForFieldsSummaryFocus("t1");
    const region = await open();
    await waitFor(() => expect(document.activeElement).toBe(region));
  });
});

describe("the boxes with no field yet", () => {
  it("are the first section, with their count, a row each and a Set up badge", async () => {
    serve();
    await open();
    const list = screen.getByRole("heading", {
      level: 2,
      name: "Boxes in the Word file",
    }).parentElement as HTMLElement;
    const headings = within(list).getAllByRole("heading", { level: 3 });
    expect(headings[0].textContent).toBe("Boxes with no field yet2");
    expect(boxRow("Costs").textContent).toBe("CostsSet up");
    expect(boxRow("HearingDate").textContent).toBe("HearingDateSet up");
  });

  it("are not listed when every box has a field", async () => {
    serve({
      ...TEMPLATE,
      boxes: FIELDS.map((f) => box(f.tag)),
      problem_items: [],
      problems: [],
    });
    render(
      <TemplatesLayout>
        <TemplateLayout>
          <FieldsPage />
        </TemplateLayout>
      </TemplatesLayout>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    expect(screen.queryByText("Boxes with no field yet")).toBeNull();
  });

  it("shows the box's pane when its row is chosen, keeping focus on the row", async () => {
    serve();
    await open();
    boxRow("Costs").focus();
    fireEvent.click(boxRow("Costs"));
    expect(boxRow("Costs").getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(boxRow("Costs"));
    expect(
      screen.getByRole("heading", { level: 2, name: "Costs" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "A text content control, used 2 times. Nothing fills it yet, so the document would print it empty."
      )
    ).toBeTruthy();
    await waitFor(() => expect(status()).toBe("Settings for Costs shown"));
  });

  it("starts at the API's suggested type and says why, for a part of a list", async () => {
    serve();
    await open();
    fireEvent.click(boxRow("Costs"));
    expect((byId("te-newtype") as HTMLSelectElement).value).toBe("from_list");
    expect(
      screen.getByText(
        "Its tag is the “Content” part of the “Legal frameworks” list, so we suggest printing it."
      )
    ).toBeTruthy();
    expect(byId("te-newtype").getAttribute("aria-describedby")).toBe(
      "te-newtype-hint"
    );
  });

  it("says a list's items were suggested, and else that the type comes from the Word control", () => {
    expect(
      proposalHint(
        field("X", { type: "dropdown", content_list: "frameworks" }),
        LISTS
      )
    ).toBe(
      "Its tag matches the “Legal frameworks” list, so we suggest asking for its items."
    );
    expect(proposalHint(field("X", { type: "date" }), LISTS)).toBe(
      "We’ve suggested a type from the Word content control."
    );
    expect(proposalHint(undefined, [])).toBe(
      "We’ve suggested a type from the Word content control."
    );
  });

  it("Create field adds the proposal's field with its settings, selects it, toasts and focuses the name", async () => {
    serve();
    await open();
    fireEvent.click(boxRow("Costs"));
    fireEvent.change(byId("te-newlabel"), { target: { value: "Costs order" } });
    fireEvent.click(screen.getByRole("button", { name: "Create field" }));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
    expect((byId("te-label") as HTMLInputElement).value).toBe("Costs order");
    expect(toast.success).toHaveBeenCalledWith("Field created for Costs");
    expect((byId("te-type") as HTMLSelectElement).value).toBe("from_list");
    expect(boxRow("Costs").getAttribute("aria-current")).toBe("true");
    // The box left the section, which now counts one, and the template is unsaved.
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Boxes with no field yet1",
      })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
  });

  it("Create field sends the new field with Save", async () => {
    serve();
    await open();
    fireEvent.click(boxRow("HearingDate"));
    expect((byId("te-newlabel") as HTMLInputElement).value).toBe(
      "Hearing date"
    );
    fireEvent.click(screen.getByRole("button", { name: "Create field" }));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(request.mock.calls.some(([, o]) => o?.method === "PUT")).toBe(true)
    );
    const body = JSON.parse(
      String(request.mock.calls.find(([, o]) => o?.method === "PUT")?.[1]?.body)
    );
    expect(body.fields.at(-1)).toMatchObject({
      tag: "HearingDate",
      label: "Hearing date",
      type: "date",
    });
  });

  it("Create field carries the proposal's part into what Save sends", async () => {
    serve();
    await open();
    fireEvent.click(boxRow("Costs"));
    fireEvent.click(screen.getByRole("button", { name: "Create field" }));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(request.mock.calls.some(([, o]) => o?.method === "PUT")).toBe(true)
    );
    const body = JSON.parse(
      String(request.mock.calls.find(([, o]) => o?.method === "PUT")?.[1]?.body)
    );
    expect(body.fields.at(-1)).toMatchObject({
      tag: "Costs",
      type: "from_list",
      part: "content",
    });
  });

  it("another type starts clean: the suggestion's list settings do not carry over", async () => {
    serve();
    await open();
    fireEvent.click(boxRow("Costs"));
    fireEvent.change(byId("te-newtype"), { target: { value: "text" } });
    fireEvent.click(screen.getByRole("button", { name: "Create field" }));
    await waitFor(() => expect(document.activeElement).toBe(byId("te-label")));
    expect((byId("te-type") as HTMLSelectElement).value).toBe("text");
    expect(document.getElementById("te-list")).toBeNull();
  });
});

describe("newFieldFor", () => {
  it("keeps the proposal for its own type, and builds a clean field for another", () => {
    const costs = box("Costs");
    const made = newFieldFor(costs, PROPOSALS.Costs, "from_list", "  ");
    expect(made).toMatchObject({
      tag: "Costs",
      label: "Costs",
      type: "from_list",
      content_list: "frameworks",
      part: "content",
    });
    const other = newFieldFor(
      box("Venue", { kind: "dropdown", options: ["A", "B"] }),
      undefined,
      "dropdown",
      "Venue"
    );
    expect(other).toMatchObject({
      type: "dropdown",
      options: ["A", "B"],
      required: true,
    });
    expect(newFieldFor(costs, undefined, "written", "W").rules).toHaveLength(1);
    expect(newFieldFor(costs, undefined, "dictated", "D").required).toBe(false);
  });

  it("finds the boxes that have no field and splits a tag into words", () => {
    expect(boxesWithoutField(BOXES, FIELDS).map((b) => b.key)).toEqual([
      "Costs",
      "HearingDate",
    ]);
    expect(labelFromTag("HearingDate")).toBe("Hearing date");
    expect(labelFromTag("ReferenceNumberOne")).toBe("Reference number one");
    expect(labelFromTag("Costs")).toBe("Costs");
  });
});

describe("the Save bar while a save is in flight", () => {
  it("keeps focus on Save: aria-disabled, not disabled, and a click does nothing", () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(
      <SaveBar stage="draft" saving onDiscard={onDiscard} onSave={onSave} />
    );
    const save = screen.getByRole("button", { name: "Save changes" });
    save.focus();
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(save);
    fireEvent.click(save);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it("works as before when no save is in flight", () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(
      <SaveBar
        stage="draft"
        saving={false}
        onDiscard={onDiscard}
        onSave={onSave}
      />
    );
    expect(
      screen
        .getByRole("button", { name: "Save changes" })
        .getAttribute("aria-disabled")
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("in the Fields step Save keeps focus while the save runs", async () => {
    let finish: (answer: ApiAnswer) => void = () => undefined;
    serve(
      TEMPLATE,
      () => new Promise<ApiAnswer>((resolve) => (finish = resolve))
    );
    await open();
    fireEvent.change(byId("te-label"), { target: { value: "Case number" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    save.focus();
    fireEvent.click(save);
    await waitFor(() =>
      expect(save.getAttribute("aria-disabled")).toBe("true")
    );
    expect(document.activeElement).toBe(save);
    fireEvent.click(save);
    expect(
      request.mock.calls.filter(([, o]) => o?.method === "PUT")
    ).toHaveLength(1);
    await act(async () => {
      finish({ data: { ...TEMPLATE, version: "v2" } });
    });
  });
});
