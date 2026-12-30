import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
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

// DIAAT-563 templates-18 (T-7, S-6.7): the settings of the four types BenchNotes fills in on the
// Fields step: written paragraphs, From a list, Same as another box and Dictated section. What is
// saved is what the live editor saves (tests/unit/templates-editor.test.tsx, the same assertions).

const state = vi.hoisted(() => ({ persona: null as unknown }));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => state.persona as typeof ME.jurisdictionAdministrator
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

/** The jurisdiction's content lists, as the live editor's tests have them. */
const LISTS: TemplateContentList[] = [
  { id: "legal_frameworks", name: "Legal frameworks", parts: [], items: [] },
  {
    id: "hearings",
    name: "Hearings",
    parts: [
      { id: "wording", name: "Wording", tag: "Wording", kind: "long_text" },
      { id: "rooms", name: "Rooms", tag: "Rooms", kind: "lines" },
      { id: "short", name: "Short name", tag: "ShortName", kind: "short_text" },
    ],
    items: [
      { id: "cvp", title: "Video (CVP)", retired: false },
      { id: "phone", title: "Telephone", retired: false },
      { id: "in_person", title: "In person", retired: true },
    ],
  },
];

const box = (key: string) => ({
  key,
  label: key,
  kind: "text" as const,
  options: [],
  count: 1,
});

const FIELDS: TemplateField[] = [
  field("Narrative", {
    label: "Narrative",
    type: "written",
    required: false,
    rules: [{ field: "", answer: "", text: "" }],
  }),
  field("Reference", { label: "Case reference" }),
  field("Outcome", {
    label: "Outcome",
    type: "dropdown",
    options: ["Allowed", "Dismissed"],
  }),
  field("Urgent", { label: "Urgent", type: "yes_no", required: false }),
];

const templateOf = (fields: TemplateField[]): AdminTemplate => ({
  id: "t1",
  name: "Case directions",
  service: null,
  file_name: "Case directions.docx",
  stage: "draft",
  sign_off: null,
  boxes: fields.map((f) => box(f.tag)),
  fields,
  problems: [],
  version: "v1",
  shared_as_base: false,
});

type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

/** A small fake of the API's template routes. `contentLists` is what the lists route answers
 * (a promise, to hold it back). */
function serve(
  fields: TemplateField[] = FIELDS,
  contentLists: () => Promise<ApiAnswer> | ApiAnswer = () => ({ data: LISTS })
) {
  let saved = templateOf(fields);
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: [saved] };
      if (endpoint === "/admin/jurisdictions/IAC/content-lists")
        return contentLists();
      if (
        endpoint === "/admin/jurisdictions/IAC/templates/t1" &&
        method === "PUT"
      ) {
        const body = JSON.parse(String(options?.body));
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

async function open(first = "Case reference") {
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
  return screen.findByRole("heading", { level: 2, name: first });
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
const choose = (name: string | RegExp) => fireEvent.click(row(name));
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const status = () => document.getElementById("sr-status")?.textContent ?? "";
const select = (id: string, value: string) =>
  fireEvent.change(byId(id), { target: { value } });
/** The options of a native select, as the user reads them. */
const optionsOf = (id: string) =>
  [...byId(id).querySelectorAll("option")].map((o) => o.textContent);

async function saved() {
  fireEvent.click(saveButton());
  await waitFor(() => expect(puts()).toHaveLength(1));
  return puts()[0].fields as TemplateField[];
}

beforeEach(() => {
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  state.persona = ME.jurisdictionAdministrator;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const paragraph = (n: number) => byId(`te-rule${n - 1}`) as HTMLTextAreaElement;
const when = (n: number) => byId(`te-ruleWhen${n - 1}`) as HTMLSelectElement;
const answer = (n: number) =>
  byId(`te-ruleAnswer${n - 1}`) as HTMLSelectElement | null;
const write = (n: number, text: string) =>
  fireEvent.change(paragraph(n), { target: { value: text } });
const addParagraph = () =>
  fireEvent.click(screen.getByRole("button", { name: "Add a paragraph" }));
const typeIs = (type: string) => select("te-type", type);

const NARRATIVE = (rules: AnswerRulesOf): TemplateField =>
  field("Narrative", {
    label: "Narrative",
    type: "written",
    required: false,
    rules,
  });
type AnswerRulesOf = NonNullable<TemplateField["rules"]>;

describe("text written here", () => {
  it("prints written paragraphs in order, always or depending on an answer", async () => {
    serve();
    await open("Narrative");
    expect(
      screen.getByRole("heading", { level: 3, name: "Paragraphs" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Printed in this order. Each prints always, or only when a question has a given answer. Insert the judge’s answers, or what BenchNotes knows: judge, jurisdiction, year and today."
      )
    ).toBeTruthy();
    // A first paragraph, printed always: no answer to choose.
    expect(when(1).value).toBe("always");
    expect(answer(1)).toBeNull();
    write(1, "The hearing took place.");
    // A second, printed only with an answer.
    addParagraph();
    expect(optionsOf("te-ruleWhen1")).toEqual([
      "Always",
      "When “Outcome” is answered",
      "When “Urgent” is answered",
    ]);
    select("te-ruleWhen1", "question:Outcome");
    expect(optionsOf("te-ruleAnswer1")).toEqual([
      "Choose an answer",
      "Allowed",
      "Dismissed",
    ]);
    select("te-ruleAnswer1", "Dismissed");
    write(2, "The appeal was dismissed. [REASONS]");
    // A third, then removed.
    addParagraph();
    fireEvent.click(screen.getByRole("button", { name: "Remove paragraph 3" }));

    const [narrative, ...others] = await saved();
    expect(narrative).toMatchObject({
      type: "written",
      rules: [
        { field: "", answer: "", text: "The hearing took place." },
        {
          field: "Outcome",
          answer: "Dismissed",
          text: "The appeal was dismissed. [REASONS]",
        },
      ],
    });
    // Other fields are saved with no paragraphs.
    for (const other of others) expect(other).not.toHaveProperty("rules");
  });

  it("lets a paragraph depend on a question tagged always", async () => {
    serve([
      NARRATIVE([{ field: "", answer: "", text: "" }]),
      field("always", { label: "Agreed", type: "yes_no" }),
    ]);
    await open("Narrative");
    select("te-ruleWhen0", "question:always");
    expect(when(1).selectedOptions[0].textContent).toBe(
      "When “Agreed” is answered"
    );
    expect(optionsOf("te-ruleAnswer0")).toEqual([
      "Choose an answer",
      "Yes",
      "No",
    ]);
    select("te-ruleAnswer0", "yes");
    write(1, "Agreed.");
    const [narrative] = await saved();
    expect(narrative.rules).toEqual([
      { field: "always", answer: "yes", text: "Agreed." },
    ]);
  });

  it("offers a list question's items as the answers a paragraph depends on", async () => {
    serve([
      NARRATIVE([{ field: "Venue", answer: "cvp", text: "By video." }]),
      field("Venue", {
        label: "Venue",
        type: "dropdown",
        content_list: "hearings",
      }),
    ]);
    await open("Narrative");
    await waitFor(() =>
      expect(optionsOf("te-ruleAnswer0")).toEqual([
        "Choose an answer",
        "Video (CVP)",
        "Telephone",
        "In person (retired)",
      ])
    );
    // By the item's title; the saved value is its id.
    expect(answer(1)?.value).toBe("cvp");
    expect(answer(1)?.selectedOptions[0].textContent).toBe("Video (CVP)");
  });

  it("does not call a list question's saved answer missing while the lists load", async () => {
    let release: (lists: ApiAnswer) => void = () => undefined;
    serve(
      [
        NARRATIVE([{ field: "Venue", answer: "cvp", text: "By video." }]),
        field("Venue", {
          label: "Venue",
          type: "dropdown",
          content_list: "hearings",
        }),
      ],
      () => new Promise<ApiAnswer>((resolve) => (release = resolve))
    );
    await open("Narrative");
    expect(answer(1)?.selectedOptions[0].textContent).toBe(
      "The answer (not loaded yet)"
    );
    release({ data: LISTS });
    await waitFor(() =>
      expect(answer(1)?.selectedOptions[0].textContent).toBe("Video (CVP)")
    );
  });

  it("shows a paragraph's answer as unchosen once its question changes, and a removed paragraph's choices go with it", async () => {
    serve([
      NARRATIVE([
        { field: "Outcome", answer: "Allowed", text: "One." },
        { field: "", answer: "", text: "" },
      ]),
      field("Outcome", {
        label: "Outcome",
        type: "dropdown",
        options: ["Allowed", "Dismissed"],
      }),
      field("Urgent", { label: "Urgent", type: "yes_no" }),
    ]);
    await open("Narrative");
    expect(answer(1)?.selectedOptions[0].textContent).toBe("Allowed");

    when(1).focus();
    select("te-ruleWhen0", "question:Urgent");
    expect(answer(1)?.value).toBe("");
    expect(answer(1)?.selectedOptions[0].textContent).toBe("Choose an answer");
    // The select keeps focus, and the next step is said.
    expect(document.activeElement).toBe(when(1));
    await waitFor(() =>
      expect(status()).toBe("Now choose the answer to “Urgent”")
    );

    // Paragraph 1 removed: the blank one takes its place, printed always.
    fireEvent.click(screen.getByRole("button", { name: "Remove paragraph 1" }));
    expect(when(1).value).toBe("always");
    expect(answer(1)).toBeNull();
  });

  it("says when the question a paragraph depends on is not in the template any more", async () => {
    serve([
      NARRATIVE([{ field: "Gone", answer: "x", text: "One." }]),
      field("Outcome", { label: "Outcome", type: "dropdown", options: ["A"] }),
    ]);
    await open("Narrative");
    expect(when(1).selectedOptions[0].textContent).toBe(
      "A question this template no longer has"
    );
    await waitFor(() =>
      expect(answer(1)?.selectedOptions[0].textContent).toBe(
        "An answer it no longer has"
      )
    );
  });

  it("puts focus in the new text box after Add, and on Add after Remove, which it announces", async () => {
    serve();
    await open("Narrative");
    addParagraph();
    expect(document.activeElement).toBe(paragraph(2));
    addParagraph();
    expect(document.activeElement).toBe(paragraph(3));
    fireEvent.click(screen.getByRole("button", { name: "Remove paragraph 2" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a paragraph" })
    );
    await waitFor(() => expect(status()).toBe("Paragraph 2 removed"));
    expect(byId("te-rule2")).toBeNull();
  });

  it("names every control by its visible text, and a Remove button by its paragraph", async () => {
    serve();
    await open("Narrative");
    addParagraph();
    for (const [role, name] of [
      ["combobox", "Paragraph 1 prints"],
      ["textbox", "Text of paragraph 1"],
      ["combobox", "Add an answer or value to paragraph 1"],
      ["button", "Remove paragraph 1"],
      ["combobox", "Paragraph 2 prints"],
      ["textbox", "Text of paragraph 2"],
      ["button", "Remove paragraph 2"],
      ["button", "Add a paragraph"],
    ] as const)
      expect(screen.getByRole(role, { name })).toBeTruthy();
    // The name of the box is not what the settings are called.
    expect(
      screen.getByRole("textbox", { name: /^Name \(only admins see this\)/ })
    ).toBeTruthy();
  });

  it("gives the paragraph text boxes the ids the problems summary moves focus to, and the limit the API has", async () => {
    serve([
      NARRATIVE([
        { field: "", answer: "", text: "One." },
        { field: "", answer: "", text: "Two." },
      ]),
    ]);
    await open("Narrative");
    for (const n of [1, 2]) {
      paragraph(n).focus();
      expect(document.activeElement).toBe(paragraph(n));
      expect(paragraph(n).maxLength).toBe(10000);
    }
  });
});

describe("an answer or value inserted into a paragraph (DIAAT-412)", () => {
  const WITH_ANSWERS = (text: string, more: TemplateField[] = []) => [
    NARRATIVE([{ field: "Outcome", answer: "Allowed", text }]),
    field("Outcome", {
      label: "First party",
      type: "dropdown",
      options: ["Claimant", "Respondent"],
    }),
    field("RepName", { label: "Representative's name" }),
    ...more,
  ];
  const add = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(
      screen.getByRole("combobox", {
        name: "Add an answer or value to paragraph 1",
      })
    );

  it("inserts a question's answer, or what BenchNotes knows, where the cursor is, and keeps the cursor after it", async () => {
    serve(WITH_ANSWERS(", Counsel"));
    const user = userEvent.setup();
    await open("Narrative");
    const text = paragraph(1);
    text.setSelectionRange(0, 0);

    const menu = screen.getByRole("combobox", {
      name: "Add an answer or value to paragraph 1",
    });
    // What it is for, read with it.
    expect(
      document
        .getElementById(menu.getAttribute("aria-describedby") ?? "")
        ?.textContent?.replace(/\s+/g, " ")
    ).toBe(
      "Puts the judge's answer to another question, or something BenchNotes knows, into this text where your cursor is. It shows here as {{name}} and is replaced in the document."
    );
    await add(user);
    // The questions the judge answers (not the written text itself), then what BenchNotes knows.
    expect(screen.getByText("The judge's answers")).toBeTruthy();
    expect(screen.getByText("What BenchNotes knows")).toBeTruthy();
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual([
      "First party",
      "Representative's name",
      "The signed-in judge's name",
      "The jurisdiction's name",
      "This year",
      "Today's date",
    ]);
    await user.click(
      screen.getByRole("option", { name: "Representative's name" })
    );
    expect(text.value).toBe("{{RepName}}, Counsel");
    // The next goes after it, not at the end.
    await add(user);
    await user.click(
      await screen.findByRole("option", { name: "Today's date" })
    );
    expect(text.value).toBe("{{RepName}}{{Today}}, Counsel");

    const [narrative] = await saved();
    expect(narrative.rules?.[0].text).toBe("{{RepName}}{{Today}}, Counsel");
  });

  it("replaces a selection", async () => {
    serve(WITH_ANSWERS("Counsel: NAME."));
    const user = userEvent.setup();
    await open("Narrative");
    paragraph(1).setSelectionRange(9, 13);
    await add(user);
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );
    expect(paragraph(1).value).toBe("Counsel: {{RepName}}.");
  });

  it("tells the year apart from a question tagged Year", async () => {
    serve(WITH_ANSWERS("", [field("Year", { label: "Year of the claim" })]));
    const user = userEvent.setup();
    await open("Narrative");
    for (const option of ["Year of the claim", "This year"]) {
      await add(user);
      await user.click(await screen.findByRole("option", { name: option }));
    }
    expect(paragraph(1).value).toBe("{{Year}}{{BenchNotes.Year}}");
  });

  it("inserts an answer at the end of a saved paragraph the admin has not clicked into", async () => {
    serve(WITH_ANSWERS("Counsel: "));
    const user = userEvent.setup();
    await open("Narrative");
    await add(user);
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );
    expect(paragraph(1).value).toBe("Counsel: {{RepName}}");
  });

  it("puts each answer into its own paragraph", async () => {
    serve([
      NARRATIVE([
        { field: "", answer: "", text: "A" },
        { field: "", answer: "", text: "B" },
      ]),
      field("RepName", { label: "Representative's name" }),
    ]);
    const user = userEvent.setup();
    await open("Narrative");
    paragraph(1).setSelectionRange(1, 1);
    paragraph(2).setSelectionRange(0, 0);
    await user.click(
      screen.getByRole("combobox", {
        name: "Add an answer or value to paragraph 2",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );
    expect(paragraph(1).value).toBe("A");
    expect(paragraph(2).value).toBe("{{RepName}}B");
  });

  it("keeps a paragraph within its limit", async () => {
    serve(WITH_ANSWERS("x".repeat(9990)));
    const user = userEvent.setup();
    await open("Narrative");
    await add(user);
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );
    expect(paragraph(1).value).toBe("x".repeat(9990));
    expect(toast.error).toHaveBeenCalledWith(
      "The paragraph is too long to add more to it."
    );
  });
});

describe("from a list", () => {
  const FROM_LIST = (change: Partial<TemplateField> = {}) =>
    field("Frameworks", {
      label: "Frameworks",
      type: "from_list",
      required: false,
      ...change,
    });
  const QUESTIONS = [
    field("Venue", {
      label: "Venue",
      type: "dropdown",
      content_list: "hearings",
    }),
    field("Rooms", {
      label: "Rooms used",
      type: "multi_select",
      content_list: "hearings",
    }),
    field("Outcome", {
      label: "Outcome",
      type: "dropdown",
      options: ["Allowed"],
    }),
  ];

  it("offers the questions that choose from a content list, with the list's name", async () => {
    serve([FROM_LIST(), ...QUESTIONS]);
    await open("Frameworks");
    // The list's name arrives after the questions.
    await waitFor(() =>
      expect(optionsOf("te-question")).toEqual([
        "Choose a question",
        "Venue (Hearings)",
        "Rooms used (Hearings)",
      ])
    );
    expect(byId("te-question").tagName.toLowerCase()).toBe("select");
    expect(
      screen.getByText("Only questions on a content list are offered.")
    ).toBeTruthy();
    // Nothing more to set until a question is chosen.
    expect(screen.queryByRole("group", { name: "Print settings" })).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Prints the items chosen in" })
    ).toBeTruthy();
  });

  it("says so, and offers nothing, when no question chooses from a content list", async () => {
    serve([FROM_LIST(), QUESTIONS[2]]);
    await open("Frameworks");
    expect(optionsOf("te-question")).toEqual(["Choose a question"]);
    expect(
      screen.getByText(
        "No question in this template chooses from a content list yet. Set one up first."
      )
    ).toBeTruthy();
  });

  it("prints the items chosen in a question, with the print settings of its list", async () => {
    serve([FROM_LIST(), ...QUESTIONS]);
    await open("Frameworks");
    await waitFor(() => expect(optionsOf("te-question")).toHaveLength(3));
    select("te-question", "Rooms");
    // Its list's parts, and how several print (a Choose several question).
    await waitFor(() =>
      expect(optionsOf("te-part")).toEqual([
        "The items’ titles",
        "Wording (long text)",
        "Rooms (lines)",
        "Short name (short text)",
      ])
    );
    expect(byId("te-printAs")).toBeTruthy();
    fireEvent.change(byId("te-textBefore"), { target: { value: "Rooms:" } });
    const [first] = await saved();
    expect(first).toMatchObject({
      type: "from_list",
      question: "Rooms",
      text_before: "Rooms:",
    });
  });

  it("asks nothing of how several print for a Choose one question, and clears what it printed when another question is chosen", async () => {
    serve([
      FROM_LIST({ question: "Rooms", part: "wording", heading: "short" }),
      ...QUESTIONS,
    ]);
    await open("Frameworks");
    await waitFor(() => expect(optionsOf("te-part")).toHaveLength(4));
    expect(byId("te-part")).toMatchObject({ value: "wording" });
    expect(byId("te-heading")).toBeTruthy();
    select("te-question", "Venue");
    // Back to the titles, with no layout for several.
    expect((byId("te-part") as HTMLSelectElement).value).toBe("title");
    expect(byId("te-printAs")).toBeNull();
    expect(byId("te-heading")).toBeNull();
    const [first] = await saved();
    expect(first).toMatchObject({ question: "Venue" });
    expect(first).not.toHaveProperty("part");
    expect(first).not.toHaveProperty("heading");
  });

  it("says when the question it prints is no longer on a content list", async () => {
    serve([FROM_LIST({ question: "Outcome" }), ...QUESTIONS]);
    await open("Frameworks");
    expect(
      (byId("te-question") as HTMLSelectElement).selectedOptions[0].textContent
    ).toBe("A question that no longer chooses from a content list");
    expect(screen.queryByRole("group", { name: "Print settings" })).toBeNull();
  });

  it("keeps an old legal framework box printing every question's items until the admin unticks it", async () => {
    serve([
      FROM_LIST({ question: "Venue", part: "wording", every_question: true }),
      ...QUESTIONS,
    ]);
    await open("Frameworks");
    const every = () =>
      screen.getByRole("checkbox", {
        name: "Also print the items chosen in the other questions on this list",
      });
    expect(every().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(every());
    const [first] = await saved();
    expect(first).not.toHaveProperty("every_question");
  });
});

describe("same as another box", () => {
  const SAME = (change: Partial<TemplateField> = {}) =>
    field("Copy", {
      label: "Copy",
      type: "same_as",
      required: false,
      ...change,
    });
  const OTHERS = [
    field("Outcome", {
      label: "Outcome",
      type: "dropdown",
      options: ["Allowed"],
    }),
    field("Findings", { label: "Findings", type: "dictated", required: false }),
  ];

  it("prints the same as another box, which the judge is not asked for", async () => {
    serve([SAME(), ...OTHERS]);
    await open("Copy");
    // The other boxes, not itself.
    expect(optionsOf("te-sameAs")).toEqual([
      "Choose a box",
      "Outcome (Outcome)",
      "Findings (Findings)",
    ]);
    select("te-sameAs", "Outcome");
    const [copy, ...others] = await saved();
    expect(copy).toMatchObject({
      tag: "Copy",
      type: "same_as",
      same_as: "Outcome",
    });
    // Sent only for its type: the other fields are saved as before.
    for (const other of others) expect(other.same_as).toBeUndefined();
  });

  it("says what it prints, and what the judge's form shows of a copy of a question", async () => {
    serve([SAME({ same_as: "Outcome" }), ...OTHERS]);
    await open("Copy");
    expect(
      screen
        .getByText(/^It prints whatever that box prints\./)
        .textContent?.replace(/\s+/g, " ")
    ).toBe(
      "It prints whatever that box prints. If that box is a question the judge answers, the judge's form shows a copy of it that starts with their answer; they can change it, and if they leave it empty it prints what the original prints."
    );
    // The prototype's sentence about the live service is not used.
    expect(screen.queryByText(/in progress in the live service/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not offer another Same as box to copy", async () => {
    serve([SAME({ same_as: "Outcome" }), ...OTHERS]);
    await open("Copy");
    choose(/Outcome/);
    typeIs("same_as");
    expect(optionsOf("te-sameAs")).toEqual([
      "Choose a box",
      "Findings (Findings)",
    ]);
  });

  it("says so on a Same as box whose source has become a copy itself", async () => {
    serve([SAME({ same_as: "Outcome" }), ...OTHERS]);
    await open("Copy");
    expect(screen.queryByRole("alert")).toBeNull();
    choose(/Outcome/);
    typeIs("same_as");
    choose(/Copy/);
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(
      "“Outcome” now prints the same as another box: choose the box it copies, or another."
    );
    // The saved choice stays on view, and the select says it is not right.
    expect(
      (byId("te-sameAs") as HTMLSelectElement).selectedOptions[0].textContent
    ).toBe("Outcome (Outcome)");
    expect(byId("te-sameAs").getAttribute("aria-invalid")).toBe("true");
  });

  it("says so when the box it copies is gone", async () => {
    serve([SAME({ same_as: "Vanished" }), ...OTHERS]);
    await open("Copy");
    expect(screen.getByRole("alert").textContent).toBe(
      "“Vanished” is not a box of this template any more: choose another."
    );
  });

  it("gives the select the id the problems summary moves focus to", async () => {
    serve([SAME(), ...OTHERS]);
    await open("Copy");
    byId("te-sameAs").focus();
    expect(document.activeElement).toBe(byId("te-sameAs"));
  });
});

describe("a dictated section", () => {
  it("says it is dictated as a section of Notes under the box's name, and has nothing else to set", async () => {
    serve([
      field("Findings", {
        label: "Findings",
        type: "dictated",
        required: false,
      }),
    ]);
    await open("Findings");
    expect(
      screen.getByRole("textbox", { name: /^Section name in Notes/ })
    ).toBeTruthy();
    const notice = document.querySelector('[data-slot="notice"]');
    expect(notice?.textContent).toBe(
      "Judges dictate this as the “Findings” section in Notes. Sections appear in the order of this list."
    );
    // An icon, not the only carrier, and hidden from a screen reader.
    expect(
      notice
        ?.querySelector('[data-slot="notice-icon"]')
        ?.getAttribute("aria-hidden")
    ).toBe("true");
    const settings = document.querySelector('[data-slot="field-settings"]');
    expect(
      settings?.querySelectorAll("input, select, textarea, button")
    ).toHaveLength(0);

    // It follows the name.
    fireEvent.change(byId("te-label"), { target: { value: "Reasons" } });
    expect(
      document.querySelector('[data-slot="notice"]')?.textContent
    ).toContain("as the “Reasons” section in Notes");
  });

  it("does not name a section that has no name yet", async () => {
    serve([
      field("Findings", { label: "", type: "dictated", required: false }),
    ]);
    await open("Findings");
    expect(document.querySelector('[data-slot="notice"]')?.textContent).toBe(
      "Judges dictate this as a section in Notes once you name it above. Sections appear in the order of this list."
    );
    // The control the API's problem is linked to.
    byId("te-label").focus();
    expect(document.activeElement).toBe(byId("te-label"));
  });

  it("changes with the type of the box", async () => {
    serve([
      field("Findings", {
        label: "Findings",
        type: "dictated",
        required: false,
      }),
    ]);
    await open("Findings");
    typeIs("written");
    expect(paragraph(1)).toBeTruthy();
    expect(document.querySelector('[data-slot="notice"]')).toBeNull();
    typeIs("same_as");
    expect(byId("te-sameAs")).toBeTruthy();
    expect(byId("te-rule0")).toBeNull();
  });
});
