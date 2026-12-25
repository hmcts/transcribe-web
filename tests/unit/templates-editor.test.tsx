import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { apiClient } from "@/lib/api-client";
import type {
  AdminTemplate,
  AvailableTemplate,
  TemplateContentList,
  TemplateField,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

// DIAAT-344: a SystemAdministrator uploads a jurisdiction's Word template, gets a
// field for each of its fill-in boxes, and sets their labels, types, whether they are
// required and their options. Fields cannot be added; saving with a box unlinked says
// which box.
// DIAAT-346: before any judge sees it, they preview it with sample details and get the
// document a judge would; a failed preview says what went wrong in plain words.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

const request = vi.mocked(apiClient.request);

// Radix Select uses DOM APIs jsdom does not have.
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

/** The jurisdiction's content lists, as the template's administrator sees them. */
const LISTS: TemplateContentList[] = [
  {
    id: "legal_frameworks",
    name: "Legal frameworks",
    parts: [],
    items: [],
  },
  {
    id: "hearings",
    name: "Hearings",
    parts: [
      { id: "wording", name: "Wording", tag: "Wording", kind: "long_text" },
      { id: "rooms", name: "Rooms", tag: "Rooms", kind: "lines" },
    ],
    items: [
      { id: "cvp", title: "Video (CVP)", retired: false },
      { id: "in_person", title: "In person", retired: true },
    ],
  },
];

const UPLOADED: AdminTemplate = {
  id: "t1",
  name: "ET judgment",
  service: null,
  file_name: "ET judgment.docx",
  stage: "draft",
  sign_off: null,
  boxes: [
    {
      key: "Reference",
      label: "Reference",
      kind: "text",
      options: [],
      count: 2,
    },
    {
      key: "Party1Title",
      label: "Party1Title",
      kind: "dropdown",
      options: ["Claimant", "Respondent"],
      count: 1,
    },
    {
      key: "JudgmentText",
      label: "Judgment text",
      kind: "text",
      options: [],
      count: 1,
    },
  ],
  fields: [
    field("Reference"),
    field("Party1Title", {
      type: "dropdown",
      options: ["Claimant", "Respondent"],
    }),
    field("JudgmentText", {
      label: "Judgment text",
      type: "dictated",
      required: false,
    }),
  ],
  problems: [],
  version: "v1",
};

/** The Hearing Details form the API gives for a template's preview: the fields a
 * judge fills, as saved. */
const formOf = (template: AdminTemplate): AvailableTemplate => ({
  id: template.id,
  name: template.name,
  service: template.service,
  fields: template.fields.flatMap((f) =>
    f.type === "dictated" ||
    f.type === "written" ||
    f.type === "from_list" ||
    f.type === "same_as" ||
    f.type === "benchnotes"
      ? []
      : [
          {
            tag: f.tag,
            label: f.label,
            type: f.type,
            required: f.required,
            options: f.options.map((o) => ({ value: o, label: o })),
          },
        ]
  ),
});

/** A small fake of the API's template routes. ``preview``, ``form``: the answers of
 * the preview and of its form. */
function serve(
  templates: AdminTemplate[] = [],
  refuse?: string[],
  preview: Record<string, unknown> = { data: new Blob(["docx"]), status: 200 },
  form?: Record<string, unknown>
) {
  let list = [...templates];
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/ET/templates" && method === "GET")
        return { data: list };
      if (endpoint === "/admin/jurisdictions/ET/content-lists")
        return { data: LISTS };
      if (
        endpoint.startsWith("/admin/jurisdictions/ET/templates") &&
        !endpoint.endsWith("/preview") &&
        method === "POST"
      ) {
        list = [UPLOADED];
        return { data: UPLOADED, status: 201 };
      }
      const part = endpoint.match(
        /^\/admin\/jurisdictions\/ET\/templates\/(\w+)\/(form|preview)$/
      );
      if (part?.[2] === "form" && method === "GET")
        return (
          form ?? {
            data: formOf(list.find((t) => t.id === part[1]) ?? UPLOADED),
          }
        );
      if (part?.[2] === "preview" && method === "POST") return preview;
      const one = endpoint.match(
        /^\/admin\/jurisdictions\/ET\/templates\/(\w+)$/
      );
      if (one && method === "PUT") {
        if (refuse)
          return {
            error: "The template cannot be saved yet.",
            problems: refuse,
            status: 400,
          };
        const body = JSON.parse(String(options?.body));
        const existing = list.find((t) => t.id === one[1]);
        if (!existing) return { error: "Not found", status: 404 };
        const { sign_off, ...fields } = body;
        // As the API: live with the sign-off sent, kept while it stays live.
        const saved = {
          ...existing,
          ...fields,
          sign_off:
            body.stage !== "live"
              ? null
              : existing.stage === "live"
                ? existing.sign_off
                : {
                    service_lead: sign_off.service_lead,
                    signed_off_at: "2026-11-12T10:00:00",
                  },
          problems: [],
          version: `v${Number(existing.version.slice(1)) + 1}`,
        };
        list = list.map((t) => (t.id === saved.id ? saved : t));
        return { data: saved };
      }
      if (one && method === "DELETE") {
        list = list.filter((t) => t.id !== one[1]);
        return { data: undefined, status: 204 };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const puts = () =>
  request.mock.calls
    .filter(([, o]) => o?.method === "PUT")
    .map(([, o]) => JSON.parse(String(o?.body)));

async function open(
  user: ReturnType<typeof userEvent.setup>,
  name = "ET judgment"
) {
  render(<TemplatesEditor code="ET" />);
  await user.click(await screen.findByRole("button", { name }));
  return screen.findByRole("region", { name: `Fields of ${name}` });
}

describe("TemplatesEditor", () => {
  beforeEach(() => {
    request.mockReset();
  });

  it("uploads a Word template as the raw file and lists its boxes as fields", async () => {
    serve();
    render(<TemplatesEditor code="ET" />);
    expect(await screen.findByText("No templates yet.")).toBeTruthy();

    const file = new File(["docx bytes"], "ET judgment.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    fireEvent.change(screen.getByLabelText("Word template to upload"), {
      target: { files: [file] },
    });

    const fields = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    const post = request.mock.calls.find(([, o]) => o?.method === "POST");
    expect(post?.[0]).toBe("/admin/jurisdictions/ET/templates");
    expect(post?.[1]?.body).toBe(file);
    expect(post?.[1]?.headers).toEqual({
      "Content-Type": "application/octet-stream",
      "X-Upload-Filename": "ET%20judgment.docx",
    });
    expect(
      (
        within(fields).getByLabelText(
          "Label of box Reference"
        ) as HTMLInputElement
      ).value
    ).toBe("Reference");
    expect(within(fields).getByText("Box Reference, 2 places")).toBeTruthy();
    expect(
      within(fields).getByText(/A section the judge dictates/)
    ).toBeTruthy();
    expect(
      (
        within(fields).getByLabelText(
          "Options for Party1Title"
        ) as HTMLTextAreaElement
      ).value
    ).toBe("Claimant\nRespondent");
    expect(screen.getByText("Draft")).toBeTruthy();
    // Only the template's boxes: there is no way to add a field.
    expect(
      screen.queryByRole("button", { name: /add (a )?field/i })
    ).toBeNull();
  });

  it("saves relabelled, retyped and reordered fields and puts it in the test group", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    // Pasted, not typed key by key: each key re-renders the whole field list,
    // which can outlast the test timeout on a busy CI agent.
    const label = within(fields).getByLabelText("Label of box Reference");
    await user.clear(label);
    await user.paste("Case number");
    await user.click(
      within(fields).getByRole("combobox", { name: "Is Case number required" })
    );
    await user.click(await screen.findByRole("option", { name: "Optional" }));
    const options = within(fields).getByLabelText("Options for Party1Title");
    await user.clear(options);
    await user.paste("Claimant\n  \nRespondent\nIntervenor");
    await user.click(
      within(fields).getByRole("button", { name: "Move Case number down" })
    );
    await user.click(within(fields).getByLabelText("Who can choose it"));
    await user.click(
      await screen.findByRole("option", {
        name: "Test: its test group and administrators can choose it",
      })
    );
    // Only going live needs the service lead's sign-off.
    expect(
      within(fields).queryByRole("group", { name: "Service lead's sign-off" })
    ).toBeNull();
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved ET judgment")
    );
    const [saved] = puts();
    // As the upload is, so Front Door's WAF does not read the admin's text.
    expect(
      request.mock.calls.find(([, o]) => o?.method === "PUT")?.[1]?.headers
    ).toEqual({ "Content-Type": "application/octet-stream" });
    expect(saved).toMatchObject({
      name: "ET judgment",
      service: null,
      stage: "test",
      version: "v1",
    });
    expect(saved.sign_off).toBeUndefined();
    expect(saved.fields.map((f: TemplateField) => f.tag)).toEqual([
      "Party1Title",
      "Reference",
      "JudgmentText",
    ]);
    expect(saved.fields[0].options).toEqual([
      "Claimant",
      "Respondent",
      "Intervenor",
    ]);
    expect(saved.fields[1]).toMatchObject({
      label: "Case number",
      required: false,
      options: [],
    });
  });

  it("names the box that has no field when it cannot be saved", async () => {
    const replaced: AdminTemplate = {
      ...UPLOADED,
      boxes: [
        ...UPLOADED.boxes,
        { key: "Costs", label: "Costs", kind: "text", options: [], count: 1 },
      ],
      problems: ["The box “Costs” (Costs) has no field linked to it."],
    };
    serve([replaced]);
    const user = userEvent.setup();
    const fields = await open(user);

    const missing = within(fields).getByRole("region", {
      name: "Before it can be saved:",
    });
    expect(
      within(missing).getByText(
        "The box “Costs” (Costs) has no field linked to it."
      )
    ).toBeTruthy();
    expect(screen.getByText("Incomplete")).toBeTruthy();

    await user.click(
      within(fields).getByRole("button", { name: "Link a field" })
    );
    expect(within(fields).getByLabelText("Label of box Costs")).toBeTruthy();
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields.map((f: TemplateField) => f.tag)).toContain(
      "Costs"
    );
  });

  it("shows what the API says is missing when a save is refused", async () => {
    serve([UPLOADED], ["“Party1Title” needs at least one option."]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.clear(within(fields).getByLabelText("Options for Party1Title"));
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    const missing = await within(fields).findByRole("region", {
      name: "Before it can be saved:",
    });
    expect(
      within(missing).getByText("“Party1Title” needs at least one option.")
    ).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith(
      "The template cannot be saved yet: see what is missing."
    );
  });

  it("takes options of up to 400 characters, and says which is longer (DIAAT-525)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);
    const longest = "A fee award is made ".padEnd(400, "x");
    const box = within(fields).getByLabelText("Options for Party1Title");

    await user.clear(box);
    await user.click(box);
    await user.paste(`Claimant\n\n${longest}y`);
    // Numbered as saved, blank lines left out, as the API names it.
    expect(
      within(fields).getByText(
        "Option 2 is 401 characters: an option can be up to 400."
      )
    ).toBeTruthy();
    expect(box.getAttribute("aria-invalid")).toBe("true");

    await user.clear(box);
    await user.click(box);
    await user.paste(`Claimant\n\n${longest}`);
    expect(within(fields).queryByText(/an option can be up to 400/)).toBeNull();
    expect(box.getAttribute("aria-invalid")).toBeNull();
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[1].options).toEqual(["Claimant", longest]);
  });

  it("counts an option's characters as the API does, not UTF-16 units (DIAAT-525)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);
    // 𝒜 is one character but two UTF-16 units.
    const box = within(fields).getByLabelText("Options for Party1Title");

    await user.clear(box);
    await user.click(box);
    await user.paste(`${"x".repeat(399)}𝒜`);
    expect(within(fields).queryByText(/an option can be up to 400/)).toBeNull();
    expect(box.getAttribute("aria-invalid")).toBeNull();

    await user.paste("𝒜");
    expect(
      within(fields).getByText(
        "Option 1 is 401 characters: an option can be up to 400."
      )
    ).toBeTruthy();
  });

  it("groups the types: the questions the judge answers, then what BenchNotes fills in", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Reference" })
    );
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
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
    screen.getByText("Questions the judge answers");
    screen.getByText("Filled in by BenchNotes");
    await user.click(screen.getByRole("option", { name: "Text written here" }));
    // Like the dictated judgment, it is no longer asked of the judge.
    expect(within(fields).getAllByText("Not asked")).toHaveLength(2);
    await user.click(
      within(fields).getByLabelText("Text of paragraph 1 of Reference")
    );
    await user.paste("Heard in {{Jurisdiction}}.");
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      type: "written",
      source: null,
      rules: [{ field: "", answer: "", text: "Heard in {{Jurisdiction}}." }],
    });
  });

  it("prints the same as another box, which the judge is not asked for", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Reference" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Same as another box" })
    );
    expect(within(fields).getAllByText("Not asked")).toHaveLength(2);
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Box whose content Reference prints",
      })
    );
    // The other boxes, not itself.
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual(["Party1Title (Party1Title)", "Judgment text (JudgmentText)"]);
    await user.click(
      screen.getByRole("option", { name: "Party1Title (Party1Title)" })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      tag: "Reference",
      type: "same_as",
      same_as: "Party1Title",
      required: false,
    });
    // Sent only for its type: the other fields are saved as before.
    expect(puts()[0].fields[1].same_as).toBeUndefined();
  });

  it("does not offer another Same as box to copy", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "same_as",
            same_as: "Party1Title",
            required: false,
          }),
          field("Party1Title", {
            type: "dropdown",
            options: ["Claimant", "Respondent"],
          }),
          field("JudgmentText", {
            label: "Judgment text",
            type: "dictated",
            required: false,
          }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Party1Title" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Same as another box" })
    );
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Box whose content Party1Title prints",
      })
    );
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual(["Judgment text (JudgmentText)"]);
  });

  it("says so on a Same as box whose source has become a copy itself", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "same_as",
            same_as: "Party1Title",
            required: false,
          }),
          field("Party1Title", {
            label: "Party title",
            type: "dropdown",
            options: ["Claimant", "Respondent"],
          }),
          field("JudgmentText", {
            label: "Judgment text",
            type: "dictated",
            required: false,
          }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    expect(within(fields).queryByRole("alert")).toBeNull();

    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Party title" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Same as another box" })
    );

    expect(
      within(fields)
        .getAllByRole("alert")
        .map((a) => a.textContent)
    ).toContain(
      "“Party title” now prints the same as another box: choose the box it copies, or another."
    );
  });

  it("chooses a question's options from a content list, and prints a part of the items chosen", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    // The question offers the list's items, not typed options.
    await user.click(
      within(fields).getByRole("combobox", { name: "Options of Party1Title" })
    );
    await user.click(await screen.findByRole("option", { name: "Hearings" }));
    expect(
      within(fields).queryByLabelText("Options for Party1Title")
    ).toBeNull();

    // Another box prints the wording of the items chosen in it.
    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Reference" })
    );
    await user.click(
      await screen.findByRole("option", { name: "From a list" })
    );
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Question whose items Reference prints",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Party1Title" })
    );
    await user.click(
      within(fields).getByRole("combobox", { name: "What Reference prints" })
    );
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual(["Their titles", "Wording (long text)", "Rooms (lines)"]);
    await user.click(
      screen.getByRole("option", { name: "Wording (long text)" })
    );
    // Long text is printed under a heading, not on one line.
    expect(
      within(fields).queryByRole("combobox", {
        name: "How Reference prints several",
      })
    ).toBeNull();
    await user.click(
      within(fields).getByRole("combobox", { name: "Heading of Reference" })
    );
    await user.click(await screen.findByRole("option", { name: "Its title" }));
    const reference = within(fields)
      .getByRole("combobox", { name: "What Reference prints" })
      .closest("td") as HTMLElement;
    await user.click(
      within(reference).getByLabelText("Text before it (optional)")
    );
    await user.paste("The hearing:");
    await user.click(
      within(reference).getByLabelText(
        "When nothing is chosen, print (optional)"
      )
    );
    await user.paste("No hearing.");
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    const [printed, question] = puts()[0].fields;
    expect(printed).toMatchObject({
      type: "from_list",
      required: false,
      question: "Party1Title",
      part: "wording",
      heading: "title",
      text_before: "The hearing:",
      empty_text: "No hearing.",
    });
    expect(question).toMatchObject({
      type: "dropdown",
      content_list: "hearings",
      options: [],
    });
    expect(question).not.toHaveProperty("question");
  });

  it("keeps an old legal framework box printing every question's items until the admin unticks it", async () => {
    // As the API reads a template from before content lists: its legal framework box
    // prints the frameworks chosen in each Legal issues question.
    const old: AdminTemplate = {
      ...UPLOADED,
      boxes: [
        ...UPLOADED.boxes,
        {
          key: "MoreIssues",
          label: "MoreIssues",
          kind: "text",
          options: [],
          count: 1,
        },
      ],
      fields: [
        field("Reference", {
          type: "from_list",
          required: false,
          question: "Party1Title",
          part: "wording",
          every_question: true,
        }),
        field("Party1Title", {
          type: "multi_select",
          content_list: "hearings",
        }),
        UPLOADED.fields[2],
        field("MoreIssues", { type: "multi_select", content_list: "hearings" }),
      ],
    };
    serve([old]);
    const user = userEvent.setup();
    const fields = await open(user);
    const every = within(fields).getByRole("checkbox", {
      name: "Also print the items chosen in the other questions on this list",
    });
    expect(every.getAttribute("aria-checked")).toBe("true");
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      type: "from_list",
      every_question: true,
    });

    // Loaded again after the save.
    const again = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    await user.click(
      within(again).getByRole("checkbox", {
        name: "Also print the items chosen in the other questions on this list",
      })
    );
    await user.click(within(again).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1].fields[0]).not.toHaveProperty("every_question");
  });

  it("drops a list's print settings when the question goes back to typed options, and asks Choose one for no layout", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);
    const party = within(fields)
      .getByRole("combobox", { name: "Options of Party1Title" })
      .closest("td") as HTMLElement;

    await user.click(
      within(party).getByRole("combobox", { name: "Options of Party1Title" })
    );
    await user.click(await screen.findByRole("option", { name: "Hearings" }));
    // One answer: nothing several to lay out.
    expect(
      within(party).queryByRole("combobox", {
        name: "How Party1Title prints several",
      })
    ).toBeNull();
    await user.click(within(party).getByLabelText("Text before it (optional)"));
    await user.paste("Heard:");
    await user.click(
      within(party).getByRole("combobox", { name: "Options of Party1Title" })
    );
    await user.click(await screen.findByRole("option", { name: "Typed here" }));
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    const saved = puts()[0].fields[1];
    expect(saved).toMatchObject({
      type: "dropdown",
      options: ["Claimant", "Respondent"],
    });
    expect(saved).not.toHaveProperty("content_list");
    expect(saved).not.toHaveProperty("text_before");
  });

  it("starts a short text with the signed-in judge's name, saved only when ticked (DIAAT-438)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    const reference = within(fields)
      .getByRole("combobox", { name: "Type of Reference" })
      .closest("tr") as HTMLElement;
    await user.click(
      within(reference).getByRole("checkbox", {
        name: "Start with the signed-in judge's name (they can change it)",
      })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      type: "text",
      prefill: "judge_name",
    });
    expect(puts()[0].fields[1]).not.toHaveProperty("prefill");
  });

  it("hides a question's title on Hearing Details, and sends it only when hidden (DIAAT-438)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("checkbox", {
        name: "Hide title on Hearing Details for Reference",
      })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({ hide_label: true });
    expect(puts()[0].fields[1]).not.toHaveProperty("hide_label");
    // The judge is not asked for the dictated text: there is no title to hide.
    expect(
      within(fields).queryByRole("checkbox", {
        name: "Hide title on Hearing Details for Judgment text",
      })
    ).toBeNull();
  });

  it("offers Other on a choice, and sends it only when set (DIAAT-526)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    // A short text has no options: no Other.
    expect(
      within(fields).queryByRole("checkbox", {
        name: "Offer “Other” for Reference",
      })
    ).toBeNull();
    await user.click(
      within(fields).getByRole("checkbox", {
        name: "Offer “Other” for Party1Title",
      })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const saved = puts()[0].fields;
    expect(
      saved.find((f: { tag: string }) => f.tag === "Party1Title")
    ).toMatchObject({
      other: true,
    });
    expect(
      saved.find((f: { tag: string }) => f.tag === "Reference")
    ).not.toHaveProperty("other");
  });

  it("shows a hidden title again when the box is unticked (DIAAT-438)", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", { hide_label: true }),
          ...UPLOADED.fields.slice(1),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    const hide = within(fields).getByRole("checkbox", {
      name: "Hide title on Hearing Details for Reference",
    });
    expect(hide.getAttribute("aria-checked")).toBe("true");
    await user.click(hide);
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).not.toHaveProperty("hide_label");
  });

  it("shows a short text saved with the judge's name ticked, and drops it once unticked (DIAAT-438)", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", { prefill: "judge_name" }),
          ...UPLOADED.fields.slice(1),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    const type = within(fields).getByRole("combobox", {
      name: "Type of Reference",
    });
    expect(type.textContent).toBe("Short text");
    const judge = within(type.closest("tr") as HTMLElement).getByRole(
      "checkbox",
      { name: "Start with the signed-in judge's name (they can change it)" }
    );
    expect(judge.getAttribute("aria-checked")).toBe("true");
    await user.click(judge);
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({ type: "text" });
    expect(puts()[0].fields[0]).not.toHaveProperty("prefill");
  });

  it("prints written paragraphs in order, always or depending on an answer (DIAAT-411)", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Reference" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Text written here" })
    );
    // A first paragraph, printed always: no answer to choose.
    expect(
      within(fields).getByRole("combobox", {
        name: "When paragraph 1 of Reference prints",
      }).textContent
    ).toBe("Always");
    expect(
      within(fields).queryByRole("combobox", {
        name: "Answer of paragraph 1 of Reference",
      })
    ).toBeNull();
    await user.click(
      within(fields).getByLabelText("Text of paragraph 1 of Reference")
    );
    await user.paste("The hearing took place.");
    // A second, printed only with an answer.
    await user.click(
      within(fields).getByRole("button", { name: "Add a paragraph" })
    );
    await user.click(
      within(fields).getByRole("combobox", {
        name: "When paragraph 2 of Reference prints",
      })
    );
    await user.click(
      await screen.findByRole("option", {
        name: "When Party1Title is answered",
      })
    );
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Answer of paragraph 2 of Reference",
      })
    );
    await user.click(await screen.findByRole("option", { name: "Respondent" }));
    await user.click(
      within(fields).getByLabelText("Text of paragraph 2 of Reference")
    );
    await user.paste("The respondent did not attend. [REASONS]");
    // A third, then removed.
    await user.click(
      within(fields).getByRole("button", { name: "Add a paragraph" })
    );
    await user.click(
      within(fields).getByRole("button", {
        name: "Remove paragraph 3 of Reference",
      })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      type: "written",
      rules: [
        { field: "", answer: "", text: "The hearing took place." },
        {
          field: "Party1Title",
          answer: "Respondent",
          text: "The respondent did not attend. [REASONS]",
        },
      ],
    });
    // Other fields are saved with no paragraphs.
    expect(puts()[0].fields[1]).not.toHaveProperty("rules");
  });

  it("lets a paragraph depend on a question tagged always", async () => {
    serve([
      {
        ...UPLOADED,
        boxes: UPLOADED.boxes.map((b) =>
          b.key === "Party1Title" ? { ...b, key: "always", label: "Agreed" } : b
        ),
        fields: UPLOADED.fields.map((f) =>
          f.tag === "Party1Title"
            ? {
                ...f,
                tag: "always",
                label: "Agreed",
                type: "yes_no",
                options: [],
              }
            : f
        ),
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    await user.click(
      within(fields).getByRole("combobox", { name: "Type of Reference" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Text written here" })
    );
    const when = within(fields).getByRole("combobox", {
      name: "When paragraph 1 of Reference prints",
    });
    await user.click(when);
    await user.click(
      await screen.findByRole("option", { name: "When Agreed is answered" })
    );
    expect(when.textContent).toBe("When Agreed is answered");
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Answer of paragraph 1 of Reference",
      })
    );
    await user.click(await screen.findByRole("option", { name: "Yes" }));
    await user.click(
      within(fields).getByLabelText("Text of paragraph 1 of Reference")
    );
    await user.paste("Agreed.");
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0].rules).toEqual([
      { field: "always", answer: "yes", text: "Agreed." },
    ]);
  });

  it("offers a list question's items as the answers a paragraph depends on", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [{ field: "Party1Title", answer: "cvp", text: "By video." }],
          }),
          field("Party1Title", {
            type: "dropdown",
            options: [],
            content_list: "hearings",
          }),
          UPLOADED.fields[2],
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    const answer = within(fields).getByRole("combobox", {
      name: "Answer of paragraph 1 of Reference",
    });
    expect(answer.textContent).toBe("Video (CVP)");
    await user.click(answer);
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual(["Video (CVP)", "In person (retired)"]);
  });

  it("shows a paragraph's answer as unchosen once its question changes, and a removed paragraph's choices go with it (DIAAT-411)", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [
              { field: "Party1Title", answer: "Respondent", text: "One." },
              { field: "", answer: "", text: "" },
            ],
          }),
          ...UPLOADED.fields.slice(1),
          field("Agreed", { type: "yes_no" }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    const answerOf = (n: number) =>
      within(fields).queryByRole("combobox", {
        name: `Answer of paragraph ${n} of Reference`,
      });
    const whenOf = (n: number) =>
      within(fields).getByRole("combobox", {
        name: `When paragraph ${n} of Reference prints`,
      });
    expect(answerOf(1)?.textContent).toBe("Respondent");

    await user.click(whenOf(1));
    await user.click(
      await screen.findByRole("option", { name: "When Agreed is answered" })
    );
    expect(answerOf(1)?.textContent).toBe("with the answer");

    // Paragraph 1 removed: the blank one takes its place, printed always.
    await user.click(
      within(fields).getByRole("button", {
        name: "Remove paragraph 1 of Reference",
      })
    );
    expect(whenOf(1).textContent).toBe("Always");
    expect(answerOf(1)).toBeNull();
  });

  it("inserts a question's answer, or what BenchNotes knows, into a paragraph where the cursor is (DIAAT-412)", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [
              { field: "Party1Title", answer: "Respondent", text: ", Counsel" },
            ],
          }),
          field("Party1Title", {
            label: "First party",
            type: "dropdown",
            options: ["Claimant", "Respondent"],
          }),
          UPLOADED.fields[2],
          field("RepName", { label: "Representative's name" }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    const text = within(fields).getByLabelText(
      "Text of paragraph 1 of Reference"
    ) as HTMLTextAreaElement;
    text.setSelectionRange(0, 0);

    const add = within(fields).getByRole("combobox", {
      name: "Add an answer or value to paragraph 1 of Reference",
    });
    // What it is for, read with it.
    expect(
      document
        .getElementById(add.getAttribute("aria-describedby") ?? "")
        ?.textContent?.replace(/\s+/g, " ")
    ).toBe(
      "Puts the judge's answer to another question, or something BenchNotes knows, into this text where your cursor is. It shows here as {{name}} and is replaced in the document."
    );
    await user.click(add);
    // The questions the judge answers (not the dictated text, nor itself), then what
    // BenchNotes knows.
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
    await user.click(
      within(fields).getByRole("combobox", {
        name: "Add an answer or value to paragraph 1 of Reference",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Today's date" })
    );
    expect(text.value).toBe("{{RepName}}{{Today}}, Counsel");
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0].rules[0].text).toBe(
      "{{RepName}}{{Today}}, Counsel"
    );
  });

  it("tells the year apart from a question tagged Year", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [{ field: "", answer: "", text: "" }],
          }),
          ...UPLOADED.fields.slice(1),
          field("Year", { label: "Year of the claim" }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    const add = async (option: string) => {
      await user.click(
        within(fields).getByRole("combobox", {
          name: "Add an answer or value to paragraph 1 of Reference",
        })
      );
      await user.click(await screen.findByRole("option", { name: option }));
    };
    await add("Year of the claim");
    await add("This year");
    expect(
      (
        within(fields).getByLabelText(
          "Text of paragraph 1 of Reference"
        ) as HTMLTextAreaElement
      ).value
    ).toBe("{{Year}}{{BenchNotes.Year}}");
  });

  it("inserts an answer at the end of a saved paragraph the admin has not clicked into (DIAAT-412)", async () => {
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [
              { field: "Party1Title", answer: "Respondent", text: "Counsel: " },
            ],
          }),
          ...UPLOADED.fields.slice(1),
          field("RepName", { label: "Representative's name" }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("combobox", {
        name: "Add an answer or value to paragraph 1 of Reference",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );
    expect(
      (
        within(fields).getByLabelText(
          "Text of paragraph 1 of Reference"
        ) as HTMLTextAreaElement
      ).value
    ).toBe("Counsel: {{RepName}}");
  });

  it.each([
    // "{{RepName}}" is 11 characters; the limit is 10,000.
    ["reaches the limit exactly", "x".repeat(9989), null, true],
    ["would pass the limit", "x".repeat(9990), null, false],
    [
      "replaces a selection, within the limit",
      "x".repeat(10000),
      [0, 11],
      true,
    ],
    ["replaces a selection, past the limit", "x".repeat(10000), [0, 10], false],
  ] as const)("keeps a paragraph within its limit when an answer is inserted: %s (DIAAT-412)", async (_, saved, selection, inserted) => {
    vi.mocked(toast.error).mockClear();
    serve([
      {
        ...UPLOADED,
        fields: [
          field("Reference", {
            type: "written",
            required: false,
            rules: [
              { field: "Party1Title", answer: "Respondent", text: saved },
            ],
          }),
          ...UPLOADED.fields.slice(1),
          field("RepName", { label: "Representative's name" }),
        ],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    const text = within(fields).getByLabelText(
      "Text of paragraph 1 of Reference"
    ) as HTMLTextAreaElement;
    if (selection) text.setSelectionRange(selection[0], selection[1]);

    await user.click(
      within(fields).getByRole("combobox", {
        name: "Add an answer or value to paragraph 1 of Reference",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Representative's name" })
    );

    if (inserted) {
      expect(text.value.length).toBeLessThanOrEqual(10000);
      expect(text.value).toContain("{{RepName}}");
      expect(toast.error).not.toHaveBeenCalled();
    } else {
      expect(text.value).toBe(saved);
      expect(toast.error).toHaveBeenCalledWith(
        "The paragraph is too long to add more to it."
      );
    }
  });

  it("edits the options of a box tagged like one of Object's own properties", async () => {
    const odd: AdminTemplate = {
      ...UPLOADED,
      boxes: [
        {
          key: "__proto__",
          label: "Outcome",
          kind: "dropdown",
          options: ["Allowed"],
          count: 1,
        },
      ],
      fields: [
        field("__proto__", {
          label: "Outcome",
          type: "dropdown",
          options: ["Allowed"],
        }),
      ],
    };
    serve([odd]);
    const user = userEvent.setup();
    const fields = await open(user);

    const options = within(fields).getByLabelText(
      "Options for Outcome"
    ) as HTMLTextAreaElement;
    expect(options.value).toBe("Allowed");
    await user.type(options, "{Enter}Dismissed");
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].fields[0]).toMatchObject({
      tag: "__proto__",
      options: ["Allowed", "Dismissed"],
    });
  });

  it("allows no edits while a save is under way, which the saved copy would drop", async () => {
    serve([UPLOADED]);
    const fake = request.getMockImplementation();
    let finish: () => void = () => undefined;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (options?.method === "PUT")
          await new Promise<void>((resolve) => (finish = resolve));
        return fake?.(endpoint, options) as ReturnType<
          typeof apiClient.request
        >;
      }
    );
    const user = userEvent.setup();
    const fields = await open(user);
    const label = () =>
      within(screen.getByRole("region", { name: /Fields of/ })).getByLabelText(
        "Label of box Reference"
      );

    await user.click(within(fields).getByRole("button", { name: "Save" }));

    expect(label().matches(":disabled")).toBe(true);
    expect(
      within(fields)
        .getByRole("combobox", { name: "Type of Reference" })
        .matches(":disabled")
    ).toBe(true);
    expect(
      (
        within(fields).getByRole("button", {
          name: "Save",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    // Nor can another template be opened, or one uploaded, meanwhile.
    expect(
      screen.getByRole("button", { name: "ET judgment" }).matches(":disabled")
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: /Upload a Word template/ })
        .matches(":disabled")
    ).toBe(true);
    finish();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved ET judgment")
    );
    await waitFor(() => expect(label().matches(":disabled")).toBe(false));
  });

  it("keeps unsaved edits when the open template is chosen again, and asks before leaving them", async () => {
    const second: AdminTemplate = { ...UPLOADED, id: "t2", name: "Reasons" };
    serve([UPLOADED, second]);
    const confirm = vi.spyOn(window, "confirm");
    const user = userEvent.setup();
    const fields = await open(user);
    const label = () =>
      within(screen.getByRole("region", { name: /Fields of/ })).getByLabelText(
        "Label of box Reference"
      ) as HTMLInputElement;

    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      " number"
    );
    await user.click(screen.getByRole("button", { name: "ET judgment" })); // the open one
    expect(label().value).toBe("Reference number");
    expect(confirm).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: "Reasons" }));
    expect(confirm).toHaveBeenCalledWith(
      "Discard your unsaved changes to ET judgment?"
    );
    expect(
      screen.getByRole("region", { name: "Fields of ET judgment" })
    ).toBeTruthy();
    expect(label().value).toBe("Reference number");

    confirm.mockReturnValueOnce(true);
    await user.click(screen.getByRole("button", { name: "Reasons" }));
    expect(
      screen.getByRole("region", { name: "Fields of Reasons" })
    ).toBeTruthy();
    confirm.mockRestore();
  });

  it("applies a save from the API's answer, with no reload to go stale", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);
    const name = within(fields).getByLabelText("Name judges choose it by");
    await user.clear(name);
    await user.type(name, "Judgment");
    const gets = () =>
      request.mock.calls.filter(([, o]) => (o?.method ?? "GET") === "GET")
        .length;
    const before = gets();

    await user.click(within(fields).getByRole("button", { name: "Save" }));

    expect(
      await screen.findByRole("region", { name: "Fields of Judgment" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Judgment" })).toBeTruthy(); // the list too
    expect(gets()).toBe(before);
  });

  it("ties the options hint to its list even when the box's tag has spaces", async () => {
    const spaced: AdminTemplate = {
      ...UPLOADED,
      boxes: [
        {
          key: "Party 1 Title",
          label: "Party 1 title",
          kind: "dropdown",
          options: ["Claimant"],
          count: 1,
        },
      ],
      fields: [
        field("Party 1 Title", {
          label: "Party 1 title",
          type: "dropdown",
          options: ["Claimant"],
        }),
      ],
    };
    serve([spaced]);
    const user = userEvent.setup();
    const fields = await open(user);
    const ids =
      within(fields)
        .getByLabelText("Options for Party 1 title")
        .getAttribute("aria-describedby")
        ?.split(" ") ?? [];
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0])?.textContent).toBe(
      "One option per line, in order, each up to 400 characters."
    );
  });

  it("allows no upload until the list has loaded, which would replace it", async () => {
    serve([UPLOADED]);
    const fake = request.getMockImplementation();
    let loaded: () => void = () => undefined;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (
          endpoint === "/admin/jurisdictions/ET/templates" &&
          !options?.method
        )
          await new Promise<void>((resolve) => (loaded = resolve));
        return fake?.(endpoint, options) as ReturnType<
          typeof apiClient.request
        >;
      }
    );
    render(<TemplatesEditor code="ET" />);
    const upload = screen.getByRole("button", {
      name: /Upload a Word template/,
    });
    expect(upload.matches(":disabled")).toBe(true);
    loaded();
    await waitFor(() => expect(upload.matches(":disabled")).toBe(false));
  });

  it("locks the open field list while another template is uploaded", async () => {
    serve([UPLOADED]);
    const fake = request.getMockImplementation();
    let uploaded: () => void = () => undefined;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (options?.method === "POST")
          await new Promise<void>((resolve) => (uploaded = resolve));
        return fake?.(endpoint, options) as ReturnType<
          typeof apiClient.request
        >;
      }
    );
    const user = userEvent.setup();
    const fields = await open(user);
    const label = within(fields).getByLabelText("Label of box Reference");

    fireEvent.change(screen.getByLabelText("Word template to upload"), {
      target: { files: [new File(["x"], "Other.docx")] },
    });
    await waitFor(() => expect(label.matches(":disabled")).toBe(true));
    uploaded();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("asks before a new file drops unsaved edits", async () => {
    serve([UPLOADED]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const pick = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(() => undefined);
    try {
      const user = userEvent.setup();
      const fields = await open(user);
      await user.click(
        within(fields).getByRole("button", { name: "Upload a new file" })
      );
      expect(confirm).not.toHaveBeenCalled(); // nothing unsaved
      expect(pick).toHaveBeenCalledTimes(1);

      await user.type(
        within(fields).getByLabelText("Label of box Reference"),
        "!"
      );
      await user.click(
        within(fields).getByRole("button", { name: "Upload a new file" })
      );
      expect(confirm).toHaveBeenCalledWith(
        "Uploading a new file discards your unsaved changes to ET judgment. Continue?"
      );
      expect(pick).toHaveBeenCalledTimes(1); // not opened
      confirm.mockReturnValue(true);
      await user.click(
        within(fields).getByRole("button", { name: "Upload a new file" })
      );
      expect(pick).toHaveBeenCalledTimes(2);

      fireEvent.change(
        document.getElementById("template-replace-t1") as HTMLInputElement,
        { target: { files: [new File(["x"], "v2.docx")] } }
      );
      await waitFor(() =>
        expect(request).toHaveBeenCalledWith(
          expect.stringContaining("replace=t1"),
          expect.anything()
        )
      );
      expect(confirm).toHaveBeenCalledTimes(2); // not asked again for the chosen file
    } finally {
      confirm.mockRestore();
      pick.mockRestore();
    }
  });

  it("warns before the tab closes with unsaved edits", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    render(<TemplatesEditor code="ET" />);
    await user.click(
      await screen.findByRole("button", { name: "ET judgment" })
    );
    const fields = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);

    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      "!"
    );
    expect(leave()).toBe(true);
  });

  it("says when the API is too old to have templates", async () => {
    request.mockResolvedValue({ error: "Not Found", status: 404 });
    render(<TemplatesEditor code="ET" />);
    expect(
      await screen.findByText("Templates need the latest version of the API.")
    ).toBeTruthy();
  });
});

describe("Deleting a template (DIAAT-528)", () => {
  beforeEach(() => {
    request.mockReset();
  });

  const deletes = () =>
    request.mock.calls.filter(([, o]) => o?.method === "DELETE");

  async function openIn(
    user: ReturnType<typeof userEvent.setup>,
    template: AdminTemplate
  ) {
    serve([template]);
    render(
      <TemplatesEditor code="ET" jurisdictionName="Employment Tribunals" />
    );
    await user.click(
      await screen.findByRole("button", { name: "ET judgment" })
    );
    const fields = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    await user.click(
      within(fields).getByRole("button", { name: "Delete template" })
    );
    return { fields, dialog: await screen.findByRole("alertdialog") };
  }

  it("asks first, naming the template and its jurisdiction, and Cancel keeps it", async () => {
    const user = userEvent.setup();
    const { dialog } = await openIn(user, UPLOADED);

    expect(dialog.textContent).toContain(
      "You’re about to permanently delete ‘ET judgment’ from the Employment Tribunals jurisdiction. Are you sure you want to continue?"
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(deletes()).toEqual([]);
    expect(screen.getByRole("button", { name: "ET judgment" })).toBeTruthy();
  });

  it("returns focus to Delete template when the dialog closes", async () => {
    const user = userEvent.setup();
    serve([{ ...UPLOADED, stage: "live" }]);
    render(<TemplatesEditor code="ET" />);
    await user.click(
      await screen.findByRole("button", { name: "ET judgment" })
    );
    const fields = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    // Found before the dialog opens: it hides the rest of the page meanwhile.
    const button = within(fields).getByRole("button", {
      name: "Delete template",
    });

    await user.click(button);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "OK" }));
    await waitFor(() => expect(document.activeElement).toBe(button));

    await user.click(button);
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("deletes a draft only once Permanently Delete is chosen", async () => {
    const user = userEvent.setup();
    const { dialog } = await openIn(user, UPLOADED);

    await user.click(
      within(dialog).getByRole("button", { name: "Permanently Delete" })
    );

    expect(await screen.findByText("No templates yet.")).toBeTruthy();
    expect(deletes().map(([endpoint]) => endpoint)).toEqual([
      "/admin/jurisdictions/ET/templates/t1",
    ]);
    expect(toast.success).toHaveBeenCalledWith("Deleted ET judgment");
  });

  it("will not delete a live template: it must be moved to Draft first", async () => {
    const user = userEvent.setup();
    const { dialog } = await openIn(user, { ...UPLOADED, stage: "live" });

    expect(dialog.textContent).toContain(
      "This template is currently live and cannot be deleted. Please change its status to Draft before attempting to delete it."
    );
    expect(
      within(dialog).queryByRole("button", { name: "Permanently Delete" })
    ).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "OK" }));
    expect(deletes()).toEqual([]);
  });

  it("will not delete one in test either", async () => {
    const user = userEvent.setup();
    const { dialog } = await openIn(user, { ...UPLOADED, stage: "test" });

    expect(dialog.textContent).toContain(
      "This template is in test, so its test group can choose it, and cannot be deleted."
    );
    expect(
      within(dialog).queryByRole("button", { name: "Permanently Delete" })
    ).toBeNull();
  });

  it("asks for Draft to be saved when it is chosen but not saved yet", async () => {
    const user = userEvent.setup();
    serve([{ ...UPLOADED, stage: "live" }]);
    render(<TemplatesEditor code="ET" />);
    await user.click(
      await screen.findByRole("button", { name: "ET judgment" })
    );
    const fields = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    await user.click(within(fields).getByLabelText("Who can choose it"));
    await user.click(
      await screen.findByRole("option", {
        name: "Draft: no judge can choose it",
      })
    );
    await user.click(
      within(fields).getByRole("button", { name: "Delete template" })
    );

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "You have changed its status to Draft: save it, then delete it."
    );
    expect(deletes()).toEqual([]);
  });
});

describe("Switching a template on for everyone (DIAAT-347)", () => {
  beforeEach(() => {
    request.mockReset();
  });

  async function chooseLive(
    user: ReturnType<typeof userEvent.setup>,
    fields: HTMLElement
  ) {
    await user.click(within(fields).getByLabelText("Who can choose it"));
    await user.click(
      await screen.findByRole("option", {
        name: "Live: all its judges can choose it",
      })
    );
  }

  it("goes live only with the service lead's sign-off, then says who gave it", async () => {
    serve([{ ...UPLOADED, stage: "test" }]);
    const user = userEvent.setup();
    const fields = await open(user);

    await chooseLive(user, fields);
    const signOff = within(fields).getByRole("group", {
      name: "Service lead's sign-off",
    });
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    expect(signOff.textContent).toContain(
      "Enter the service lead's name and tick that they have signed it off."
    );
    expect(puts()).toEqual([]);

    await user.click(
      within(signOff).getByLabelText("Service lead who signed it off")
    );
    await user.paste("A Lead");
    await user.click(
      within(signOff).getByLabelText("The service lead has signed this off")
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({
      stage: "live",
      sign_off: { service_lead: "A Lead", confirmed: true },
    });
    const reopened = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    expect(reopened.textContent).toContain(
      "Signed off by A Lead on 12 November 2026."
    );
    expect(
      within(reopened).queryByRole("group", { name: "Service lead's sign-off" })
    ).toBeNull();
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("does not ask again when a live template is saved", async () => {
    serve([
      {
        ...UPLOADED,
        stage: "live",
        sign_off: {
          service_lead: "A Lead",
          signed_off_at: "2026-11-12T10:00:00",
        },
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      "!"
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].stage).toBe("live");
    expect(puts()[0].sign_off).toBeUndefined();
  });
});

describe("Previewing a template (DIAAT-346)", () => {
  let saved: { name: string; blob: Blob }[];
  let click: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    request.mockReset();
    saved = [];
    const blobs = new Map<string, Blob>();
    URL.createObjectURL = vi.fn((blob: Blob) => {
      const url = `blob:${blobs.size}`;
      blobs.set(url, blob);
      return url;
    });
    URL.revokeObjectURL = vi.fn();
    click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved.push({
          name: this.download,
          blob: blobs.get(this.href) as Blob,
        });
      });
    return () => click.mockRestore();
  });

  async function openPreview(user: ReturnType<typeof userEvent.setup>) {
    const fields = await open(user);
    const preview = within(fields).getByRole("region", {
      name: "Preview ET judgment",
    });
    await user.click(
      within(preview).getByRole("button", { name: "Fill in sample details" })
    );
    await within(preview).findByRole("button", { name: "Download preview" });
    return { fields, preview };
  }

  const previews = () =>
    request.mock.calls.filter(([endpoint]) => endpoint.endsWith("/preview"));

  it("fills the judges' form with sample details and downloads the document a judge would get", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const { preview } = await openPreview(user);

    expect(preview.textContent).toContain(
      "Judges cannot choose this template yet."
    );
    const reference = within(preview).getByLabelText(
      /^Reference/
    ) as HTMLInputElement;
    expect(reference.value).toBe("Sample Reference");
    expect(within(preview).getByRole("combobox").textContent).toContain(
      "Claimant"
    );
    await user.clear(reference);
    await user.click(reference);
    await user.paste("1234/2026");
    await user.click(
      within(preview).getByRole("button", { name: "Download preview" })
    );

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("Preview - ET judgment.docx");
    expect(document.querySelector("a[download]")).toBeNull();
    const [[endpoint, options, as]] = previews();
    expect(endpoint).toBe("/admin/jurisdictions/ET/templates/t1/preview");
    expect(as).toEqual({ as: "blob" });
    expect(JSON.parse(String(options?.body))).toEqual({
      values: { Reference: "1234/2026", Party1Title: "Claimant" },
      version: "v1",
    });
    expect(within(preview).queryByRole("alert")).toBeNull();
  });

  it.each([
    [
      "the API's problems with the details",
      {
        error: "The hearing details do not fit the template.",
        problems: [
          "“Party1Title” has a choice that is not one of its options.",
        ],
        status: 400,
      },
      "“Party1Title” has a choice that is not one of its options.",
    ],
    [
      "the API's own message",
      {
        error:
          "BenchNotes could not fill this Word file, so judges would not get a document from it either.",
        status: 400,
      },
      "BenchNotes could not fill this Word file, so judges would not get a document from it either.",
    ],
    [
      "a page that is not the API's (the firewall's)",
      { error: "HTTP error! status: 403", status: 403 },
      "BenchNotes could not make the preview (error 403). Try again, and if it keeps failing, contact the BenchNotes team.",
    ],
    [
      "a method the server does not take (405)",
      {
        error:
          "Method POST not allowed for /admin/jurisdictions/ET/templates/t1/preview",
        status: 405,
      },
      "BenchNotes could not make the preview (error 405). Try again, and if it keeps failing, contact the BenchNotes team.",
    ],
    [
      "no answer at all",
      { error: "Failed to fetch" },
      "BenchNotes could not be reached to make the preview. Check your connection and try again.",
    ],
  ])("says in plain words why it failed: %s", async (_, answer, shown) => {
    serve([UPLOADED], undefined, answer);
    const user = userEvent.setup();
    const { preview } = await openPreview(user);

    await user.click(
      within(preview).getByRole("button", { name: "Download preview" })
    );

    const alert = await within(preview).findByRole("alert");
    expect(alert.textContent).toContain("The preview could not be made.");
    expect(alert.textContent).toContain(shown);
    expect(saved).toEqual([]);
  });

  it("says in plain words why the sample details form could not be opened", async () => {
    serve([UPLOADED], undefined, undefined, { error: "Failed to fetch" });
    const user = userEvent.setup();
    const fields = await open(user);
    const preview = within(fields).getByRole("region", {
      name: "Preview ET judgment",
    });

    await user.click(
      within(preview).getByRole("button", { name: "Fill in sample details" })
    );

    const alert = await within(preview).findByRole("alert");
    expect(alert.textContent).toContain(
      "BenchNotes could not be reached to make the preview. Check your connection and try again."
    );
  });

  it("says when only the test group can choose the template", async () => {
    serve([{ ...UPLOADED, stage: "test" }]);
    const user = userEvent.setup();
    const fields = await open(user);

    expect(
      within(fields).getByRole("region", { name: "Preview ET judgment" })
        .textContent
    ).toContain(
      "Only its test group and administrators can choose this template."
    );
  });

  it("asks for the required details before making a preview", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const { preview } = await openPreview(user);

    await user.clear(within(preview).getByLabelText(/^Reference/));
    await user.click(
      within(preview).getByRole("button", { name: "Download preview" })
    );

    expect(within(preview).getByRole("alert").textContent).toContain(
      "Fill in the required sample details first."
    );
    expect(within(preview).getByText("Reference is required")).toBeTruthy();
    expect(previews()).toEqual([]);
  });

  it("waits for edits to be saved, and keeps the sample details through the save", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const { fields, preview } = await openPreview(user);
    const reference = within(preview).getByLabelText(/^Reference/);
    await user.clear(reference);
    await user.click(reference);
    await user.paste("1234/2026");

    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      "!"
    );
    expect(preview.textContent).toContain(
      "Save your changes first: the preview is made from the saved template."
    );
    expect(
      within(preview)
        .getByRole("button", { name: "Download preview" })
        .matches(":disabled")
    ).toBe(true);

    await user.click(within(fields).getByRole("button", { name: "Save" }));
    const reopened = await screen.findByRole("region", {
      name: "Preview ET judgment",
    });
    await user.click(
      await within(reopened).findByRole("button", {
        name: "Fill in sample details",
      })
    );
    const kept = (await within(reopened).findByLabelText(
      /^Reference/
    )) as HTMLInputElement;
    expect(kept.value).toBe("1234/2026");
  });

  async function saveAndReopen(user: ReturnType<typeof userEvent.setup>) {
    await user.click(
      within(
        screen.getByRole("region", { name: "Fields of ET judgment" })
      ).getByRole("button", { name: "Save" })
    );
    const reopened = await screen.findByRole("region", {
      name: "Preview ET judgment",
    });
    await user.click(
      await within(reopened).findByRole("button", {
        name: "Fill in sample details",
      })
    );
    await within(reopened).findByRole("button", { name: "Download preview" });
    return reopened;
  }

  async function chooseType(
    user: ReturnType<typeof userEvent.setup>,
    label: string,
    type: string
  ) {
    await user.click(
      within(
        screen.getByRole("region", { name: "Fields of ET judgment" })
      ).getByRole("combobox", { name: `Type of ${label}` })
    );
    await user.click(await screen.findByRole("option", { name: type }));
  }

  async function sentValues(
    user: ReturnType<typeof userEvent.setup>,
    preview: HTMLElement
  ) {
    await user.click(
      within(preview).getByRole("button", { name: "Download preview" })
    );
    await waitFor(() => expect(previews()).toHaveLength(1));
    return JSON.parse(String(previews()[0][1]?.body)).values;
  }

  it("gives a new sample for an answer its field's new type cannot take", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    await openPreview(user); // Reference: "Sample Reference"

    await chooseType(user, "Reference", "Yes / No");
    const preview = await saveAndReopen(user);

    expect(
      (
        within(preview).getByRole("radio", { name: "Yes" }) as HTMLElement
      ).getAttribute("aria-checked")
    ).toBe("true");
    expect(await sentValues(user, preview)).toEqual({
      Reference: true,
      Party1Title: "Claimant",
    });
  });

  it.each([
    ["not a calendar date", "2026-02-31", "today's sample"],
    ["a date with spaces", " 2026-02-03 ", "2026-02-03"],
  ])("keeps a text answer as a date only when it is one: %s", async (_, typed, kept) => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const { preview: first } = await openPreview(user);
    const reference = within(first).getByLabelText(/^Reference/);
    await user.clear(reference);
    await user.click(reference);
    await user.paste(typed);

    await chooseType(user, "Reference", "Date");
    const preview = await saveAndReopen(user);

    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const sample = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    expect((await sentValues(user, preview)).Reference).toBe(
      kept === "today's sample" ? sample : kept
    );
  });

  it("keeps cleared answers unanswered through a save", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const { fields, preview: first } = await openPreview(user);
    await user.click(
      within(first).getByRole("button", { name: "Clear answers" })
    );

    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      "!"
    );
    const preview = await saveAndReopen(user);

    expect(
      (within(preview).getByLabelText(/^Reference/) as HTMLInputElement).value
    ).toBe("");
    expect(within(preview).getByRole("combobox").textContent).toContain(
      "Choose"
    );
  });

  it("ignores a form that answers after the editor reopened", async () => {
    serve([UPLOADED]);
    const served = request.getMockImplementation();
    let answerLate: () => void = () => undefined;
    let held = false;
    request.mockImplementation((endpoint, ...rest) => {
      if (!held && endpoint.endsWith("/form")) {
        held = true;
        return new Promise((resolve) => {
          answerLate = () => resolve(served?.(endpoint, ...rest) as never);
        });
      }
      return served?.(endpoint, ...rest) as never;
    });
    const user = userEvent.setup();
    const fields = await open(user);
    await user.click(
      within(
        within(fields).getByRole("region", { name: "Preview ET judgment" })
      ).getByRole("button", { name: "Fill in sample details" })
    );

    // Saved while the first form is on its way: the editor reopens.
    await user.type(
      within(fields).getByLabelText("Label of box Reference"),
      "!"
    );
    const preview = await saveAndReopen(user);
    const reference = within(preview).getByLabelText(
      /^Reference/
    ) as HTMLInputElement;
    await user.clear(reference);
    await user.click(reference);
    await user.paste("1234/2026");

    answerLate();
    await act(async () => {
      await Promise.resolve();
    });

    expect(reference.value).toBe("1234/2026");
    expect((await sentValues(user, preview)).Reference).toBe("1234/2026");
  });

  it("drops choices no longer offered, keeping the ones still offered", async () => {
    serve([
      {
        ...UPLOADED,
        fields: UPLOADED.fields.map((f) =>
          f.tag === "Party1Title" ? { ...f, type: "multi_select" } : f
        ),
      },
    ]);
    const user = userEvent.setup();
    let { preview } = await openPreview(user); // Party1Title: ["Claimant"]
    await user.click(
      within(preview).getByRole("checkbox", { name: "Respondent" })
    );

    const options = within(
      screen.getByRole("region", { name: "Fields of ET judgment" })
    ).getByLabelText("Options for Party1Title");
    await user.clear(options);
    await user.paste("Respondent\nIntervenor");
    preview = await saveAndReopen(user);

    expect(
      within(preview)
        .getByRole("checkbox", { name: "Respondent" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(await sentValues(user, preview)).toEqual({
      Reference: "Sample Reference",
      Party1Title: ["Respondent"],
    });
  });

  it("is not offered until every box has a complete field", async () => {
    serve([
      {
        ...UPLOADED,
        problems: ["The box “Costs” (Costs) has no field linked to it."],
      },
    ]);
    const user = userEvent.setup();
    const fields = await open(user);
    const preview = within(fields).getByRole("region", {
      name: "Preview ET judgment",
    });

    expect(preview.textContent).toContain(
      "Link every box to a field and save before previewing"
    );
    expect(
      within(preview)
        .getByRole("button", { name: "Fill in sample details" })
        .matches(":disabled")
    ).toBe(true);
  });
});

describe("A template's history, and going back (DIAAT-348)", () => {
  beforeEach(() => {
    request.mockReset();
  });

  const LIVE: AdminTemplate = {
    ...UPLOADED,
    stage: "live",
    sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
    fields: UPLOADED.fields.map((f) =>
      f.tag === "Reference" ? { ...f, label: "Broken" } : f
    ),
    version: "v5",
  };

  /** The template routes, with its history and going back to version 1. */
  function serveHistory() {
    serve([LIVE]);
    const templates = request.getMockImplementation();
    if (!templates) throw new Error("serve() sets the fake API");
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (endpoint === "/admin/jurisdictions/ET/templates/t1/history")
          return {
            data: {
              versions: [
                {
                  number: 2,
                  saved_at: "2026-11-12T15:00:00Z",
                  saved_by: {
                    id: "u1",
                    email: "admin@example.test",
                    name: null,
                  },
                  restored_from: null,
                  first: false,
                  content_as_now: true,
                  changes: [
                    {
                      setting: "fields.Reference.label",
                      before: "Reference",
                      after: "Broken",
                    },
                  ],
                },
                {
                  number: 1,
                  saved_at: "2026-11-12T14:00:00Z",
                  saved_by: {
                    id: "u1",
                    email: "admin@example.test",
                    name: null,
                  },
                  restored_from: null,
                  first: true,
                  content_as_now: false,
                  changes: [],
                },
              ],
            },
          };
        if (
          endpoint ===
            "/admin/jurisdictions/ET/templates/t1/history/1/restore" &&
          options?.method === "POST"
        )
          return { data: { ...LIVE, fields: UPLOADED.fields, version: "v6" } };
        return templates(endpoint, options);
      }
    );
  }

  it("shows who changed a field and what it was, and goes back for judges at once", async () => {
    serveHistory();
    const user = userEvent.setup();
    const fields = await open(user);
    expect(within(fields).getByDisplayValue("Broken")).toBeTruthy();
    const history = screen.getByRole("region", { name: "History" });

    await user.click(
      within(history).getByRole("button", { name: "Show who changed what" })
    );
    expect(
      (await within(history).findByText(/Field Reference: question/)).closest(
        "li"
      )?.textContent
    ).toBe("Field Reference: question: was Reference, now Broken");
    await user.click(
      within(history).getByRole("button", { name: "Go back to version 1" })
    );
    await user.click(
      within(history).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "ET judgment is back to version 1."
      )
    );
    const reopened = await screen.findByRole("region", {
      name: "Fields of ET judgment",
    });
    expect(within(reopened).queryByDisplayValue("Broken")).toBeNull();
    const restore = request.mock.calls.find(([endpoint]) =>
      endpoint.endsWith("/restore")
    );
    expect(JSON.parse(String(restore?.[1]?.body))).toEqual({ version: "v5" });
    // Still live, with the sign-off it had: who can choose it is unchanged.
    expect(within(reopened).getByText(/Signed off by A Lead/)).toBeTruthy();
  });

  it("locks the fields, the list and uploads until going back is done", async () => {
    serveHistory();
    const routes = request.getMockImplementation();
    if (!routes) throw new Error("serveHistory() sets the fake API");
    let answerRestore: () => void = () => undefined;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (endpoint.endsWith("/restore"))
          await new Promise<void>((resolve) => {
            answerRestore = resolve;
          });
        return routes(endpoint, options);
      }
    );
    const user = userEvent.setup();
    const fields = await open(user);
    const history = screen.getByRole("region", { name: "History" });
    await user.click(
      within(history).getByRole("button", { name: "Show who changed what" })
    );
    await user.click(
      await within(history).findByRole("button", {
        name: "Go back to version 1",
      })
    );
    await user.click(
      within(history).getByRole("button", {
        name: "Confirm: go back to version 1",
      })
    );

    // Edits made now would be dropped when the field list reopens.
    expect(
      within(fields).getByDisplayValue("Broken").matches(":disabled")
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "ET judgment" }).matches(":disabled")
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: /Upload a Word template/ })
        .matches(":disabled")
    ).toBe(true);
    answerRestore();

    // The field list reopens (a new one) from the API's copy, open to edits again.
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Fields of ET judgment" }))
          .getByLabelText(/^Name judges/)
          .matches(":disabled")
      ).toBe(false)
    );
    expect(screen.queryByDisplayValue("Broken")).toBeNull();
  });
});

describe("A template shared as a base (DIAAT-336)", () => {
  beforeEach(() => {
    request.mockReset();
  });

  const SHARED = {
    id: "base1",
    name: "Generic judgment",
    service: null,
    jurisdiction: "EMP",
    jurisdiction_name: "Employment Tribunals",
    field_count: 3,
  };
  const COPY: AdminTemplate = {
    ...UPLOADED,
    id: "copy1",
    name: "Generic judgment",
    shared_as_base: false,
    started_from: {
      template_id: "base1",
      name: "Generic judgment",
      jurisdiction: "EMP",
      jurisdiction_name: "Employment Tribunals",
      copied_at: "2026-11-23T10:00:00+00:00",
    },
  };

  /** The list, the shared templates and starting from one. */
  function serveShared(shared: (typeof SHARED)[]) {
    let list: AdminTemplate[] = [];
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        const method = options?.method ?? "GET";
        if (
          endpoint === "/admin/jurisdictions/ET/templates" &&
          method === "GET"
        )
          return { data: list };
        if (endpoint === "/admin/jurisdictions/ET/base-templates")
          return { data: shared };
        if (
          endpoint === "/admin/jurisdictions/ET/templates/from-base" &&
          method === "POST"
        ) {
          list = [COPY];
          return { data: COPY, status: 201 };
        }
        if (endpoint.endsWith("/history")) return { data: { versions: [] } };
        throw new Error(`Unexpected ${method} ${endpoint}`);
      }
    );
  }

  it("shares a template as a base for other jurisdictions", async () => {
    serve([{ ...UPLOADED, shared_as_base: false }]);
    const user = userEvent.setup();
    const fields = await open(user);

    await user.click(
      within(fields).getByRole("checkbox", {
        name: "Share as a base template for other jurisdictions",
      })
    );
    await user.click(within(fields).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].shared_as_base).toBe(true);
  });

  it("offers no sharing against an API from before it, and sends none", async () => {
    serve([UPLOADED]);
    const user = userEvent.setup();
    const fields = await open(user);

    expect(
      within(fields).queryByRole("checkbox", {
        name: "Share as a base template for other jurisdictions",
      })
    ).toBeNull();
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).not.toHaveProperty("shared_as_base");
  });

  it("starts a template from a copy of a shared one, and says where it came from", async () => {
    serveShared([SHARED]);
    const user = userEvent.setup();
    render(<TemplatesEditor code="ET" />);
    await screen.findByText("No templates yet.");

    await user.click(
      screen.getByRole("button", { name: "Start from a shared template" })
    );
    const picker = await screen.findByRole("region", {
      name: "Start from a shared template",
    });
    expect(
      await within(picker).findByText(
        "Generic judgment (Employment Tribunals), 3 fields"
      )
    ).toBeTruthy();
    await user.click(
      within(picker).getByRole("button", { name: "Start from it" })
    );

    const fields = await screen.findByRole("region", {
      name: "Fields of Generic judgment",
    });
    const post = request.mock.calls.find(([, o]) => o?.method === "POST");
    expect(post?.[0]).toBe("/admin/jurisdictions/ET/templates/from-base");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      template_id: "base1",
    });
    expect(
      within(fields).getByText(
        "Started from a copy of Generic judgment (Employment Tribunals) on 23 November 2026. Changes to that template do not change this one."
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("region", { name: "Start from a shared template" })
    ).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(
        /^Started Generic judgment from a copy of Generic judgment/
      )
    );
  });

  it("says when no jurisdiction shares a template yet", async () => {
    serveShared([]);
    const user = userEvent.setup();
    render(<TemplatesEditor code="ET" />);
    await screen.findByText("No templates yet.");

    await user.click(
      screen.getByRole("button", { name: "Start from a shared template" })
    );
    expect(
      await screen.findByText("No jurisdiction shares a template yet.")
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Start from it",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("loads the shared templates again when starting from one fails", async () => {
    let lists = 0;
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        const method = options?.method ?? "GET";
        if (endpoint === "/admin/jurisdictions/ET/templates")
          return { data: [] };
        if (endpoint === "/admin/jurisdictions/ET/base-templates") {
          lists += 1;
          return { data: lists === 1 ? [SHARED] : [] };
        }
        if (method === "POST")
          return {
            error: "That template is no longer shared as a base.",
            status: 404,
          };
        throw new Error(`Unexpected ${method} ${endpoint}`);
      }
    );
    const user = userEvent.setup();
    render(<TemplatesEditor code="ET" />);
    await screen.findByText("No templates yet.");
    await user.click(
      screen.getByRole("button", { name: "Start from a shared template" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Start from it" })
    );

    expect(
      await screen.findByText("No jurisdiction shares a template yet.")
    ).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith(
      "That template is no longer shared as a base."
    );
  });

  it("locks the open field list while a copy of a shared template is made", async () => {
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        const method = options?.method ?? "GET";
        if (endpoint === "/admin/jurisdictions/ET/templates")
          return { data: [UPLOADED] };
        if (endpoint === "/admin/jurisdictions/ET/base-templates")
          return { data: [SHARED] };
        if (endpoint.endsWith("/history")) return { data: { versions: [] } };
        if (method === "POST") return new Promise(() => undefined); // still copying
        throw new Error(`Unexpected ${method} ${endpoint}`);
      }
    );
    const user = userEvent.setup();
    const fields = await open(user);
    await user.click(
      screen.getByRole("button", { name: "Start from a shared template" })
    );
    const picker = await screen.findByRole("region", {
      name: "Start from a shared template",
    });
    await within(picker).findByText(
      /Generic judgment \(Employment Tribunals\)/
    );
    await user.click(
      within(picker).getByRole("button", { name: "Start from it" })
    );

    await waitFor(() =>
      expect(
        within(fields)
          .getByLabelText("Label of box Reference")
          .matches(":disabled")
      ).toBe(true)
    );
  });
});
