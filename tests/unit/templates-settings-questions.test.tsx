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

// DIAAT-563 templates-17 (T-6, S-6.7): the settings of the seven question types on the Fields
// step: what every question has, short text's judge name, the options of Choose one and Choose
// several (typed or from a content list), and how the items chosen print. What is saved is what
// the live editor saves (tests/unit/templates-editor.test.tsx, the same assertions).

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
  field("Reference", { label: "Case reference" }),
  field("Narrative", { label: "Narrative", type: "long_text" }),
  field("HeardOn", { label: "Heard on", type: "date" }),
  field("Count", { label: "Number of parties", type: "number" }),
  field("Urgent", { label: "Urgent", type: "yes_no", required: false }),
  field("Outcome", {
    label: "Outcome",
    type: "dropdown",
    options: ["Allowed", "Dismissed"],
  }),
  field("Rooms", {
    label: "Rooms used",
    type: "multi_select",
    options: ["Room 1", "Room 2"],
  }),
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
const typeSelect = () => byId("te-type") as HTMLSelectElement;
const checkbox = (name: string | RegExp) =>
  screen.getByRole("checkbox", { name });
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

describe("what every question has", () => {
  it("puts the type, the question, then the two checkboxes, and shows no hint, repeat or only-ask-when", async () => {
    serve();
    await open();
    const pane = screen
      .getByRole("heading", { level: 2, name: "Case reference" })
      .closest("section") as HTMLElement;
    const order = [
      byId("te-type"),
      byId("te-label"),
      checkbox("Judges must answer this"),
      checkbox(/^Hide title on Hearing Details/),
    ];
    for (let i = 1; i < order.length; i += 1)
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    expect(screen.getByLabelText("Field type").tagName.toLowerCase()).toBe(
      "select"
    );
    expect(byId("te-label").tagName.toLowerCase()).toBe("input");
    // The hint says screen readers still hear a hidden title.
    expect(
      screen.getByLabelText(/^Hide title on Hearing Details/).parentElement
        ?.textContent
    ).toContain("(screen readers still hear it)");
    // Not in the model (SD-5) or not built yet (SD-15).
    expect(within(pane).queryByText(/^Hint/)).toBeNull();
    expect(within(pane).queryByText(/more than one/)).toBeNull();
    expect(within(pane).queryByText(/Only ask when/)).toBeNull();
  });

  it("makes the three checkboxes 24 px, not the 18 px of the shared checkbox under .bn (AC-X4, WCAG 2.5.8)", async () => {
    serve();
    await open();
    for (const name of [
      "Judges must answer this",
      /^Hide title on Hearing Details/,
      /signed-in judge’s name/,
    ]) {
      expect(checkbox(name).className).toContain("size-6");
    }
  });

  it("shows a question's own settings only for its type", async () => {
    serve();
    await open();
    expect(
      screen.getByRole("checkbox", { name: /signed-in judge’s name/ })
    ).toBeTruthy();
    expect(byId("te-options")).toBeNull();
    for (const name of [
      /Narrative/,
      /Heard on/,
      /Number of parties/,
      /Urgent/,
    ]) {
      choose(name);
      expect(
        screen.queryByRole("checkbox", { name: /signed-in judge/ })
      ).toBeNull();
      expect(byId("te-options")).toBeNull();
      expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    }
  });

  it("describes long text, date, number and yes / no in one line each, and says Number takes any number", async () => {
    serve();
    await open();
    const description = () =>
      (
        screen
          .getAllByRole("heading", { level: 2 })
          .find((h) => h.id === "te-title") as HTMLElement
      ).nextElementSibling?.textContent;
    choose(/Narrative/);
    expect(description()).toBe("A longer answer, in a text area.");
    choose(/Heard on/);
    expect(description()).toBe("A date, checked as one.");
    choose(/Number of parties/);
    // Not "A whole number": the API accepts any finite decimal (live wins).
    expect(description()).toBe("A number.");
    choose(/Urgent/);
    expect(description()).toBe("A yes or no question.");
  });

  it("groups the types: the questions the judge answers, then what BenchNotes fills in", async () => {
    serve();
    await open();
    expect(
      [...typeSelect().querySelectorAll("optgroup")].map((g) => g.label)
    ).toEqual(["Questions the judge answers", "Filled in by BenchNotes"]);
    expect(
      [
        ...typeSelect()
          .querySelectorAll("optgroup")[0]
          .querySelectorAll("option"),
      ].map((o) => o.textContent)
    ).toEqual([
      "Short text",
      "Long text",
      "Date",
      "Number",
      "Yes / No",
      "Choose one",
      "Choose several",
    ]);
  });

  it("saves Judges must answer this as it is ticked", async () => {
    serve();
    await open();
    const required = checkbox("Judges must answer this");
    expect(required.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(required);
    const [first] = await saved();
    expect(first).toMatchObject({ tag: "Reference", required: false });
  });
});

describe("hiding a question's title (DIAAT-438)", () => {
  it("hides a question's title on Hearing Details, and sends it only when hidden", async () => {
    serve();
    await open();
    fireEvent.click(checkbox(/^Hide title on Hearing Details/));
    const fields = await saved();
    expect(fields[0]).toMatchObject({ hide_label: true });
    expect(fields[1]).not.toHaveProperty("hide_label");
  });

  it("shows a hidden title again when the box is unticked", async () => {
    serve([field("Reference", { label: "Case reference", hide_label: true })]);
    await open();
    const hide = checkbox(/^Hide title on Hearing Details/);
    expect(hide.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(hide);
    const [first] = await saved();
    expect(first).not.toHaveProperty("hide_label");
  });

  it("names the checkbox by its visible text, which comes first", async () => {
    serve();
    await open();
    expect(
      checkbox(/^Hide title on Hearing Details/).getAttribute("aria-label")
    ).toBeNull();
  });
});

describe("a short text starting with the judge's name (DIAAT-340)", () => {
  const JUDGE = "Start with the signed-in judge’s name (they can change it)";

  it("starts a short text with the signed-in judge's name, saved only when ticked", async () => {
    serve();
    await open();
    expect(checkbox(JUDGE).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(checkbox(JUDGE));
    const fields = await saved();
    expect(fields[0]).toMatchObject({ type: "text", prefill: "judge_name" });
    expect(fields[1]).not.toHaveProperty("prefill");
  });

  it("explains where the name comes from, and ties the note to the checkbox", async () => {
    serve();
    await open();
    const note = screen.getByText(
      "The name a judge saves in Your details, or else the name worked out from their email address."
    );
    expect(checkbox(JUDGE).getAttribute("aria-describedby")).toBe(note.id);
  });

  it("shows a short text saved with the judge's name ticked, and drops it once unticked", async () => {
    serve([
      field("Reference", { label: "Case reference", prefill: "judge_name" }),
    ]);
    await open();
    expect(typeSelect().value).toBe("text");
    expect(checkbox(JUDGE).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(checkbox(JUDGE));
    const [first] = await saved();
    expect(first).toMatchObject({ type: "text" });
    expect(first).not.toHaveProperty("prefill");
  });
});

describe("Choose one and Choose several", () => {
  it("types the options one per line, and ties the hint to them even when the tag has spaces", async () => {
    serve([
      field("Party 1 Title", {
        label: "Party 1 title",
        type: "dropdown",
        options: ["Claimant"],
      }),
    ]);
    await open("Party 1 title");
    const options = screen.getByLabelText("Options") as HTMLTextAreaElement;
    expect(options.id).toBe("te-options");
    expect(options.value).toBe("Claimant");
    const ids = options.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0])?.textContent).toBe(
      "One option per line, in order, each up to 400 characters."
    );
    fireEvent.change(options, {
      target: { value: "Claimant\n  \nRespondent" },
    });
    const [first] = await saved();
    expect(first.options).toEqual(["Claimant", "Respondent"]);
  });

  it("says which option is over 400 characters, numbered as saved, and takes one of 400", async () => {
    serve();
    await open();
    choose(/Outcome/);
    const options = screen.getByLabelText("Options") as HTMLTextAreaElement;
    const longest = "A fee award is made ".padEnd(400, "x");
    // Numbered as saved, blank lines left out, as the API names it.
    fireEvent.change(options, { target: { value: `Allowed\n\n${longest}y` } });
    expect(
      screen.getByText(
        "Option 2 is 401 characters: an option can be up to 400."
      )
    ).toBeTruthy();
    expect(options.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(options, { target: { value: `Allowed\n\n${longest}` } });
    expect(screen.queryByText(/an option can be up to 400/)).toBeNull();
    expect(options.getAttribute("aria-invalid")).toBeNull();
    const fields = await saved();
    expect(fields[5].options).toEqual(["Allowed", longest]);
  });

  it("counts an option's characters as the API does, not UTF-16 units", async () => {
    serve();
    await open();
    choose(/Outcome/);
    const options = screen.getByLabelText("Options") as HTMLTextAreaElement;
    // \u{1D49C} is one character but two UTF-16 units.
    const letter = "\u{1D49C}";
    fireEvent.change(options, {
      target: { value: `${"x".repeat(399)}${letter}` },
    });
    expect(screen.queryByText(/an option can be up to 400/)).toBeNull();
    fireEvent.change(options, {
      target: { value: `${"x".repeat(399)}${letter}${letter}` },
    });
    expect(
      screen.getByText(
        "Option 1 is 401 characters: an option can be up to 400."
      )
    ).toBeTruthy();
  });

  it("offers Other on a choice, and sends it only when set", async () => {
    serve();
    await open();
    // A short text has no options: no Other.
    expect(
      screen.queryByRole("checkbox", { name: "Offer \u201cOther\u201d" })
    ).toBeNull();
    choose(/Outcome/);
    fireEvent.click(checkbox("Offer \u201cOther\u201d"));
    const fields = await saved();
    expect(fields[5]).toMatchObject({ other: true });
    expect(fields[0]).not.toHaveProperty("other");
    expect(fields[6]).not.toHaveProperty("other");
  });

  it("edits the options of a box tagged like one of Object's own properties", async () => {
    serve([
      field("__proto__", {
        label: "Outcome",
        type: "dropdown",
        options: ["Allowed"],
      }),
    ]);
    await open("Outcome");
    const options = screen.getByLabelText("Options") as HTMLTextAreaElement;
    expect(options.value).toBe("Allowed");
    fireEvent.change(options, { target: { value: "Allowed\nDismissed" } });
    const [first] = await saved();
    expect(first).toMatchObject({
      tag: "__proto__",
      options: ["Allowed", "Dismissed"],
    });
  });

  it("offers Typed here and The items of a content list as radios, Typed here chosen to begin with", async () => {
    serve();
    await open();
    choose(/Outcome/);
    const group = screen.getByRole("group", { name: "Options" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual([
      "typed",
      "list",
    ]);
    expect((radios[0] as HTMLInputElement).checked).toBe(true);
    expect(within(group).getByRole("radio", { name: "Typed here" })).toBe(
      radios[0]
    );
    expect(
      within(group).getByRole("radio", { name: "The items of a content list" })
    ).toBe(radios[1]);
    // One answer: no layout for several, typed or listed.
    expect(byId("te-printAs")).toBeNull();
  });

  it("asks Choose several how several are chosen, typed here", async () => {
    serve();
    await open();
    choose(/Rooms used/);
    expect(byId("te-printAs").tagName.toLowerCase()).toBe("select");
    expect(optionsOf("te-printAs")).toEqual([
      "On one line, with commas",
      "One per line",
      "As a list: (a), (b), (c)",
    ]);
    expect(screen.getByLabelText("When several are chosen")).toBe(
      byId("te-printAs")
    );
    select("te-printAs", "letters");
    const fields = await saved();
    expect(fields[6]).toMatchObject({
      type: "multi_select",
      print_as: "letters",
    });
    expect(fields[5]).not.toHaveProperty("print_as");
  });

  it("announces the change of source, and keeps focus on the radio", async () => {
    serve();
    await open();
    choose(/Outcome/);
    const list = screen.getByRole("radio", {
      name: "The items of a content list",
    }) as HTMLInputElement;
    await waitFor(() => expect(list.disabled).toBe(false));
    list.focus();
    fireEvent.click(list);
    await waitFor(() =>
      expect(status()).toBe("Options now come from a content list")
    );
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "The items of a content list" })
    );
    expect(
      (
        screen.getByRole("radio", {
          name: "The items of a content list",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    expect(byId("te-list")).not.toBeNull();
    expect(byId("te-options")).toBeNull();

    const typed = screen.getByRole("radio", { name: "Typed here" });
    typed.focus();
    fireEvent.click(typed);
    await waitFor(() => expect(status()).toBe("Options are now typed here"));
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Typed here" })
    );
    // The options typed before come back.
    expect((byId("te-options") as HTMLTextAreaElement).value).toBe(
      "Allowed\nDismissed"
    );
  });

  it("disables the list radio and says why when the jurisdiction has no content list", async () => {
    serve(FIELDS, () => ({ data: [] }));
    await open();
    choose(/Outcome/);
    const list = (await screen.findByRole("radio", {
      name: /The items of a content list/,
    })) as HTMLInputElement;
    await waitFor(() => expect(list.disabled).toBe(true));
    expect(list.closest("label")?.textContent).toContain(
      "(this jurisdiction has none yet)"
    );
    expect(
      (screen.getByRole("radio", { name: "Typed here" }) as HTMLInputElement)
        .disabled
    ).toBe(false);
  });

  it("does not call a field's list missing while the lists load", async () => {
    let release: (answer: ApiAnswer) => void = () => undefined;
    const held = new Promise<ApiAnswer>((resolve) => {
      release = resolve;
    });
    serve(
      [
        field("Venue", {
          label: "Venue",
          type: "dropdown",
          content_list: "hearings",
        }),
      ],
      () => held
    );
    await open("Venue");
    expect(optionsOf("te-list")).toEqual(["A content list (not loaded yet)"]);
    expect(screen.queryByText(/no longer has/)).toBeNull();
    await act(async () => {
      release({ data: LISTS });
      await held;
    });
    await waitFor(() =>
      expect(optionsOf("te-list")).toEqual(["Legal frameworks", "Hearings"])
    );
    expect((byId("te-list") as HTMLSelectElement).value).toBe("hearings");
  });

  it("keeps saying that the lists could not be loaded, until Try again loads them", async () => {
    let answers = 0;
    serve(
      [
        field("Venue", {
          label: "Venue",
          type: "dropdown",
          content_list: "hearings",
        }),
      ],
      () => {
        answers += 1;
        if (answers < 3) throw new Error("The service is down");
        return { data: LISTS };
      }
    );
    await open("Venue");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The content lists could not be loaded. The service is down"
    );
    expect(optionsOf("te-list")).toEqual(["A content list (not loaded yet)"]);

    // It fails again: the message and its button stay, and focus stays on the button.
    const again = screen.getByRole("button", { name: "Try again" });
    again.focus();
    fireEvent.click(again);
    await waitFor(() =>
      expect(document.getElementById("sr-status")?.textContent).toBe(
        "The content lists still could not be loaded"
      )
    );
    expect(document.activeElement).toBe(again);

    // It loads: the message goes, the lists can be chosen, and focus is on the chosen box.
    fireEvent.click(again);
    await waitFor(() =>
      expect(optionsOf("te-list")).toEqual(["Legal frameworks", "Hearings"])
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await waitFor(() =>
      expect((document.activeElement as HTMLElement).dataset.tag).toBe("Venue")
    );
    expect(answers).toBe(3);
  });

  it("says when the list the question names is not the jurisdiction's any more", async () => {
    serve([
      field("Venue", {
        label: "Venue",
        type: "dropdown",
        content_list: "gone",
      }),
    ]);
    await open("Venue");
    await waitFor(() =>
      expect(optionsOf("te-list")).toContain(
        "A list this jurisdiction no longer has"
      )
    );
  });
});

describe("options from a content list", () => {
  const VENUE = field("Venue", {
    label: "Venue",
    type: "dropdown",
    content_list: "hearings",
  });

  const HINT =
    "Judges choose by title from its 2 items, in its order. Content lists are managed under Manage > Content lists.";

  it("says how many items judges choose from, without the retired one, and gives no link to a Jurisdiction Administrator", async () => {
    // The Jurisdiction Administrator holds templates.manage, not legal_text.manage.
    serve([VENUE]);
    await open("Venue");
    await waitFor(() => expect(byId("te-list-hint")).not.toBeNull());
    const hint = byId("te-list-hint");
    expect(hint.textContent).toBe(HINT);
    expect(within(hint).queryByRole("link")).toBeNull();
    expect(byId("te-list").getAttribute("aria-describedby")).toBe(
      "te-list-hint"
    );
  });

  it("links the Content lists page for someone who can use it", async () => {
    // Someone who manages templates and also legal text (roles combine: D1).
    state.persona = {
      ...ME.jurisdictionAdministrator,
      permissions: [
        ...ME.jurisdictionAdministrator.permissions,
        "legal_text.manage",
      ],
    };
    serve([VENUE]);
    await open("Venue");
    await waitFor(() => expect(byId("te-list-hint")).not.toBeNull());
    const hint = byId("te-list-hint");
    expect(hint.textContent).toBe(HINT);
    const link = within(hint).getByRole("link", { name: "Content lists" });
    expect(link.getAttribute("href")).toBe("/admin?tab=document-content");
  });

  it("chooses a question's options from a content list, with the Content list select named by its label", async () => {
    serve();
    await open();
    choose(/Outcome/);
    const list = screen.getByRole("radio", {
      name: "The items of a content list",
    }) as HTMLInputElement;
    await waitFor(() => expect(list.disabled).toBe(false));
    fireEvent.click(list);
    // Starts on the jurisdiction's first list; the admin picks another.
    expect(screen.getByLabelText("Content list")).toBe(byId("te-list"));
    expect((byId("te-list") as HTMLSelectElement).value).toBe(
      "legal_frameworks"
    );
    select("te-list", "hearings");
    expect(screen.queryByLabelText("Options")).toBeNull();
    const fields = await saved();
    expect(fields[5]).toMatchObject({
      type: "dropdown",
      content_list: "hearings",
      options: [],
    });
  });

  it("lays out the print settings: what prints, then before and empty text, with no layout for Choose one", async () => {
    serve([VENUE]);
    await open("Venue");
    const sets = await screen.findByRole("group", { name: "Print settings" });
    await waitFor(() =>
      expect(optionsOf("te-part")).toContain("Wording (long text)")
    );
    expect(optionsOf("te-part")).toEqual([
      "The items’ titles",
      "Wording (long text)",
      "Rooms (lines)",
      "Short name (short text)",
    ]);
    expect(byId("te-part-hint").textContent).toBe(
      "Each part of “Hearings” has its own Word tag too."
    );
    // Choose one has one answer: no layout for several.
    expect(within(sets).queryByLabelText("When several are chosen")).toBeNull();
    expect(within(sets).getByLabelText("Text before it (optional)")).toBe(
      byId("te-textBefore")
    );
    expect(
      within(sets).getByLabelText("Text when nothing is chosen (optional)")
    ).toBe(byId("te-emptyText"));
    expect(byId("te-emptyText-hint").textContent).toBe(
      "Left blank, the line is removed when nothing is chosen."
    );
  });

  it("asks Choose several how several print for a short text or lines part, and for a long text part a heading instead", async () => {
    serve([
      field("Venues", {
        label: "Venues",
        type: "multi_select",
        content_list: "hearings",
      }),
    ]);
    await open("Venues");
    await waitFor(() => expect(byId("te-part")).not.toBeNull());
    await waitFor(() => expect(optionsOf("te-part")).toHaveLength(4));
    // Titles: several on one line, a list, or one per line.
    expect(byId("te-printAs")).not.toBeNull();
    expect(byId("te-heading")).toBeNull();
    // A lines part is laid out the same way.
    select("te-part", "rooms");
    expect(byId("te-printAs")).not.toBeNull();
    expect(byId("te-heading")).toBeNull();
    // A long text part is printed under a heading, not on one line.
    select("te-part", "wording");
    expect(byId("te-printAs")).toBeNull();
    expect(optionsOf("te-heading")).toEqual([
      "No heading",
      "Each item’s title, in bold",
      "Each item’s Short name, in bold",
    ]);
    select("te-heading", "title");
    fireEvent.change(byId("te-textBefore"), {
      target: { value: "The hearing:" },
    });
    fireEvent.change(byId("te-emptyText"), {
      target: { value: "No hearing." },
    });
    const [venues] = await saved();
    expect(venues).toMatchObject({
      type: "multi_select",
      content_list: "hearings",
      part: "wording",
      heading: "title",
      text_before: "The hearing:",
      empty_text: "No hearing.",
    });
  });

  it("drops a list's print settings when the question goes back to typed options, and asks Choose one for no layout", async () => {
    serve([
      field("Venue", {
        label: "Venue",
        type: "dropdown",
        options: ["Claimant", "Respondent"],
      }),
    ]);
    await open("Venue");
    const list = screen.getByRole("radio", {
      name: "The items of a content list",
    }) as HTMLInputElement;
    await waitFor(() => expect(list.disabled).toBe(false));
    fireEvent.click(list);
    select("te-list", "hearings");
    expect(byId("te-printAs")).toBeNull();
    fireEvent.change(byId("te-textBefore"), { target: { value: "Heard:" } });
    fireEvent.click(screen.getByRole("radio", { name: "Typed here" }));
    const [venue] = await saved();
    expect(venue).toMatchObject({
      type: "dropdown",
      options: ["Claimant", "Respondent"],
    });
    expect(venue).not.toHaveProperty("content_list");
    expect(venue).not.toHaveProperty("text_before");
    expect(venue).not.toHaveProperty("part");
  });

  it("clears the print settings when another list is chosen", async () => {
    serve([
      field("Venue", {
        label: "Venue",
        type: "multi_select",
        content_list: "hearings",
        part: "wording",
        heading: "title",
        text_before: "Heard:",
      }),
    ]);
    await open("Venue");
    await waitFor(() => expect(optionsOf("te-list")).toHaveLength(2));
    select("te-list", "legal_frameworks");
    expect((byId("te-textBefore") as HTMLInputElement).value).toBe("");
    const [venue] = await saved();
    expect(venue).toMatchObject({
      content_list: "legal_frameworks",
    });
    expect(venue).not.toHaveProperty("part");
    expect(venue).not.toHaveProperty("heading");
    expect(venue).not.toHaveProperty("text_before");
  });
});

describe("a legacy legal framework box", () => {
  it("keeps an old legal framework box printing every question's items until the admin unticks it", async () => {
    serve([
      field("Frameworks", {
        label: "Frameworks",
        type: "from_list",
        required: false,
        question: "Issues",
        part: "wording",
        every_question: true,
      }),
      field("Issues", {
        label: "Issues",
        type: "multi_select",
        content_list: "hearings",
      }),
      field("MoreIssues", {
        label: "More issues",
        type: "multi_select",
        content_list: "hearings",
      }),
    ]);
    await open("Frameworks");
    const every = screen.getByRole("checkbox", {
      name: "Also print the items chosen in the other questions on this list",
    });
    expect(every.getAttribute("aria-checked")).toBe("true");
    // Any edit, to have something to save: the box keeps what it printed.
    fireEvent.change(byId("te-label"), {
      target: { value: "Legal frameworks" },
    });
    const first = await saved();
    expect(first[0]).toMatchObject({
      type: "from_list",
      label: "Legal frameworks",
      every_question: true,
    });
    // Saved, the editor opens again on the API's copy.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull()
    );
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Also print the items chosen in the other questions on this list",
      })
    );
    fireEvent.click(saveButton());
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1].fields[0]).not.toHaveProperty("every_question");
  });
});

describe("the names of the controls", () => {
  it("starts the accessible name of each setting with its visible label", async () => {
    serve([
      field("Venues", {
        label: "Venues",
        type: "multi_select",
        content_list: "hearings",
      }),
    ]);
    await open("Venues");
    await waitFor(() => expect(optionsOf("te-part")).toHaveLength(4));
    const named: [string, string][] = [
      ["combobox", "Field type"],
      ["textbox", "Question judges see"],
      ["checkbox", "Judges must answer this"],
      ["checkbox", "Hide title on Hearing Details"],
      ["radio", "Typed here"],
      ["radio", "The items of a content list"],
      ["combobox", "Content list"],
      ["combobox", "What prints"],
      ["combobox", "When several are chosen"],
      ["textbox", "Text before it (optional)"],
      ["textbox", "Text when nothing is chosen (optional)"],
    ];
    for (const [role, name] of named)
      expect(
        screen.getByRole(role as "textbox", {
          name: new RegExp(`^${name.replace(/[()]/g, "\\$&")}`),
        })
      ).toBeTruthy();
    // Optional fields say so (AC-X7).
    expect(
      screen.getByRole("group", { name: "Print settings" }).textContent
    ).toContain("(optional)");
  });

  it("gives the controls the problems summary moves focus to their ids", async () => {
    serve([
      field("Outcome", {
        label: "Outcome",
        type: "dropdown",
        options: ["Allowed"],
      }),
    ]);
    await open("Outcome");
    // `options` of the summary (templates-31) focuses this textarea; focusable and labelled.
    const options = byId("te-options");
    options.focus();
    expect(document.activeElement).toBe(options);
    const list = screen.getByRole("radio", {
      name: "The items of a content list",
    }) as HTMLInputElement;
    await waitFor(() => expect(list.disabled).toBe(false));
    fireEvent.click(list);
    // ... and `list` this select.
    const select = byId("te-list");
    select.focus();
    expect(document.activeElement).toBe(select);
    expect(select.tagName.toLowerCase()).toBe("select");
  });
});
