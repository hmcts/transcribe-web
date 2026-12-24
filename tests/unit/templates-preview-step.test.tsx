import {
  act,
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
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import PreviewPage from "@/app/admin/templates/[templateId]/preview/page";
import TemplatesLayout from "@/app/admin/templates/layout";
import { useTemplates } from "@/components/admin/templates/template-provider";
import type { MeResponse } from "@/lib/access/types";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  clearedDetails,
  detailsFittingForm,
  groupBlocks,
} from "@/lib/template-preview";
import type {
  AdminTemplate,
  AvailableTemplate,
  PreviewBlock,
  PreviewBlocks,
  TemplateFormField,
} from "@/lib/templates-api";
import { toastStore } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-20 (S-6.8, DIAAT-346, D10): the Preview step, the judges' form on the left
// and the document they would get on the right, with the live preview's behaviours kept.

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/templates/t1/preview",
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
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

const persona: MeResponse = ME.jurisdictionAdministrator;
const jurisdiction = jurisdictionContextValue(IAC, [IAC]);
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

const TEMPLATE: AdminTemplate = {
  id: "t1",
  name: "IAC judgment",
  service: null,
  file_name: "judgment.docx",
  stage: "draft",
  sign_off: null,
  boxes: [],
  fields: [
    {
      tag: "Reference",
      label: "Reference",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Judgment",
      label: "Judgment text",
      type: "dictated",
      required: false,
      options: [],
    },
  ] as AdminTemplate["fields"],
  problems: [],
  version: "v1",
};

const FORM: AvailableTemplate = {
  id: "t1",
  name: "IAC judgment",
  service: null,
  fields: [
    {
      tag: "Reference",
      label: "Reference",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Party1Title",
      label: "First party",
      type: "dropdown",
      required: false,
      options: [
        { value: "Claimant", label: "Claimant" },
        { value: "Appellant", label: "Appellant" },
      ],
    },
  ],
  sections: [{ tag: "Judgment", label: "Judgment text" }],
};

const formWith = (fields: TemplateFormField[]): AvailableTemplate => ({
  ...FORM,
  fields,
});
const text = (
  tag: string,
  required = true,
  change: Partial<TemplateFormField> = {}
): TemplateFormField => ({
  tag,
  label: tag,
  type: "text",
  required,
  options: [],
  ...change,
});

/** The document the API would read back for these details. */
function blocksFor(values: Record<string, unknown>): PreviewBlocks {
  return {
    blocks: [
      { kind: "heading", level: 1, text: "Decision and reasons" },
      {
        kind: "paragraph",
        text: `Reference: ${String(values.Reference ?? "")}`,
        runs: [
          { text: "Reference: ", bold: true },
          { text: String(values.Reference ?? ""), italic: true },
        ],
      },
      { kind: "list_item", level: 0, text: "First point" },
      { kind: "list_item", level: 1, text: "(a) Sub point" },
      { kind: "table_row", text: "A | B", cells: ["A", "B"] },
      { kind: "table_row", text: "C | D", cells: ["C", "D"] },
      {
        kind: "paragraph",
        text: "This is where the judge's dictation for “Judgment text” goes.",
        dictated: true,
        tag: "Judgment",
      },
    ],
    dictated_tags: ["Judgment"],
  };
}

interface Served {
  list: AdminTemplate[];
  form: () => Promise<Record<string, unknown>> | Record<string, unknown>;
  blocks: (
    body: Record<string, unknown>
  ) => Promise<Record<string, unknown>> | Record<string, unknown>;
  preview: () => Record<string, unknown>;
}
let served: Served;

const path = (suffix: string) =>
  `/admin/jurisdictions/IAC/templates/t1${suffix}`;
const calls = (suffix: string) =>
  request.mock.calls.filter(([endpoint]) => endpoint === path(suffix));
const bodyOf = (call: unknown[]) =>
  JSON.parse(String((call[1] as RequestInit).body));

beforeEach(() => {
  served = {
    list: [TEMPLATE],
    form: () => ({ data: FORM }),
    blocks: (body) => ({ data: blocksFor(body.values as never) }),
    preview: () => ({ data: new Blob(["docx"]), status: 200 }),
  };
  watchDownloads();
  request.mockReset();
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: served.list };
      if (endpoint === path("/form")) return served.form();
      if (endpoint === path("/preview-blocks"))
        return served.blocks(JSON.parse(String(options?.body)));
      if (endpoint === path("/preview")) return served.preview();
      return { error: `unexpected ${method} ${endpoint}`, status: 500 };
    }
  );
});

afterEach(() => {
  cleanup();
  act(() => toastStore.reset());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A step body beside the preview that saves or edits the template, as the Fields step would. */
function Probe() {
  const t = useTemplates();
  return (
    <div>
      <button
        type="button"
        onClick={() => t.setWorking((d) => ({ ...d, name: "Edited name" }))}
      >
        Make an edit
      </button>
      <button
        type="button"
        onClick={() =>
          t.current &&
          t.applySaved({
            ...t.current,
            version: `v${Number(t.current.version.slice(1)) + 1}`,
            ...(nextSave.current ?? {}),
          })
        }
      >
        Save a new version
      </button>
    </div>
  );
}
const nextSave: { current: Partial<AdminTemplate> | null } = { current: null };

function renderStep() {
  nextSave.current = null;
  return render(
    <TemplatesLayout>
      <TemplateLayout>
        <PreviewPage />
        <Probe />
      </TemplateLayout>
    </TemplatesLayout>
  );
}

async function opened({
  label = /^Reference/,
  document: withDocument = true,
}: {
  label?: string | RegExp;
  document?: boolean;
} = {}) {
  const view = renderStep();
  await screen.findByLabelText(label);
  if (withDocument)
    await screen.findByRole("group", { name: "Document preview" });
  return view;
}

/** The line of the document that reads exactly `text` (runs split it across elements). */
const docLine = (text: string) =>
  screen.getByText((_, el) => el?.tagName === "P" && el.textContent === text);

const saved: { name: string; blob: Blob }[] = [];
function watchDownloads() {
  saved.length = 0;
  const blobs = new Map<string, Blob>();
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:${blobs.size}`;
    blobs.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    saved.push({ name: this.download, blob: blobs.get(this.href) as Blob });
  });
}

const download = () =>
  screen.getByRole("button", { name: "Download preview (.docx)" });
const toasts = () =>
  toastStore.getSnapshot().map((t) => String(t.message as string));

describe("the Preview step: the judges' form and the document", () => {
  it("shows the judges' form on the left and the document on the right, with the live intro and stage note", async () => {
    await opened();

    const left = screen.getByRole("region", { name: "What judges see" });
    const right = screen.getByRole("region", { name: "The document they get" });
    expect(
      (within(left).getByLabelText(/^Reference/) as HTMLInputElement).value
    ).toBe("Sample Reference");
    expect(left.textContent).toContain("What judges see in Details");
    expect(
      within(right).getByRole("group", { name: "Document preview" })
    ).toBeTruthy();
    expect(
      screen.getByText(/Fill in the form as a judge would\./).textContent
    ).toBe(
      "Fill in the form as a judge would. The document on the right is what they’d get. Dictated sections show as placeholders. Judges cannot choose this template yet."
    );
    expect(right.textContent).toContain(
      "This shows the layout. Download the preview for the exact Word document."
    );
    // Heading levels under the frame's h1: h2 for the panes, h3 for the form's own heading.
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent)
        .sort()
    ).toEqual(["The document they get", "What judges see"]);
    expect(
      screen.getByRole("heading", { level: 3, name: "Hearing details" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 5 })).toBeNull();
  });

  it("says when only the test group can choose the template", async () => {
    served.list = [{ ...TEMPLATE, stage: "test" }];
    await opened();
    expect(
      screen.getByText(/Fill in the form as a judge would\./).textContent
    ).toContain(
      "Only its test group and administrators can choose this template."
    );
  });

  it("says nothing about who can choose a live template", async () => {
    served.list = [{ ...TEMPLATE, stage: "live" }];
    await opened();
    expect(
      screen.getByText(/Fill in the form as a judge would\./).textContent
    ).toBe(
      "Fill in the form as a judge would. The document on the right is what they’d get. Dictated sections show as placeholders."
    );
  });

  it("fills the judges' form with sample details and downloads the document a judge would get", async () => {
    const user = userEvent.setup();
    await opened();
    const reference = screen.getByLabelText(/^Reference/) as HTMLInputElement;
    expect(screen.getByRole("combobox").textContent).toContain("Claimant");

    await user.clear(reference);
    await user.click(reference);
    await user.paste("1234/2026");
    await user.click(download());

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("Preview - IAC judgment.docx");
    expect(document.querySelector("a[download]")).toBeNull();
    const [call] = calls("/preview");
    expect((call[1] as RequestInit).method).toBe("POST");
    expect(call[2]).toEqual({ as: "blob" });
    expect(bodyOf(call)).toEqual({
      values: { Reference: "1234/2026", Party1Title: "Claimant" },
      version: "v1",
    });
    expect(screen.queryByText("The preview could not be made.")).toBeNull();
  });

  it("fills with sample answers and clears with the form's own Clear answers, once", async () => {
    const user = userEvent.setup();
    await opened();
    const reference = screen.getByLabelText(/^Reference/) as HTMLInputElement;
    await user.clear(reference);
    await user.type(reference, "x");

    await user.click(
      screen.getByRole("button", { name: "Fill with sample answers" })
    );
    expect(reference.value).toBe("Sample Reference");
    expect(toasts()).toContain("Filled with sample answers");

    // One Clear control, the form's, with its live name; the page adds no second one.
    await user.click(screen.getByRole("button", { name: "Clear answers" }));
    expect(reference.value).toBe("");
    expect(screen.queryAllByRole("button", { name: /^Clear/ })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("has the keyboard order buttons, then the form, then the document", async () => {
    await opened();
    const fill = screen.getByRole("button", {
      name: "Fill with sample answers",
    });
    const reference = screen.getByLabelText(/^Reference/);
    const doc = screen.getByRole("group", { name: "Document preview" });
    const precedes = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(precedes(fill, download())).toBe(true);
    expect(precedes(download(), reference)).toBe(true);
    expect(precedes(reference, doc)).toBe(true);
    // Tab stops, in order: the document pane is focusable for scrolling and comes last.
    expect(doc.tabIndex).toBe(0);
  });
});

describe("the document on the right", () => {
  it("draws the blocks in a serif document style, and is not a live region", async () => {
    await opened();
    const doc = screen.getByRole("group", { name: "Document preview" });
    expect(doc.getAttribute("aria-live")).toBe("off");
    expect(doc.getAttribute("role")).not.toBe("status");
    expect(doc.closest("[aria-live]:not([aria-live='off'])")).toBeNull();
    await waitFor(() =>
      expect(within(doc).getByText("Decision and reasons")).toBeTruthy()
    );
    expect(
      within(doc).getByRole("heading", {
        level: 3,
        name: "Decision and reasons",
      })
    ).toBeTruthy();
    // Bold and italic runs.
    expect(
      within(doc).getByText("Reference:", { selector: "strong" })
    ).toBeTruthy();
    expect(
      within(doc).getByText("Sample Reference", { selector: "em" })
    ).toBeTruthy();
    // A list, and a table.
    const items = within(doc).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "First point",
      "(a) Sub point",
    ]);
    const table = within(doc).getByRole("table", {
      name: "Table in the document",
    });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(
      within(table)
        .getAllByRole("cell")
        .map((c) => c.textContent)
    ).toEqual(["A", "B", "C", "D"]);
    expect((doc.firstElementChild as HTMLElement).style.fontFamily).toContain(
      "serif"
    );
  });

  it("shows a dictated section as a bordered placeholder block that starts 'Dictated: {label}'", async () => {
    await opened();
    const doc = screen.getByRole("group", { name: "Document preview" });
    const block = await waitFor(() => {
      const found = doc.querySelector("[data-dictated='Judgment']");
      if (!found) throw new Error("not drawn yet");
      return found as HTMLElement;
    });
    expect(block.textContent?.startsWith("Dictated: Judgment text")).toBe(true);
    expect(block.textContent).toContain(
      "This is where the judge's dictation for “Judgment text” goes."
    );
    expect(block.className).toContain("border-2");
  });

  it("says when the document was cut", async () => {
    served.blocks = (body) => ({
      data: { ...blocksFor(body.values as never), truncated: true },
    });
    await opened();
    expect(
      await screen.findByText(
        "The preview is shortened. Download the preview for the whole document."
      )
    ).toBeTruthy();
  });

  it("asks for the document with the saved version and the details a judge would send", async () => {
    await opened();
    await waitFor(() => expect(calls("/preview-blocks")).toHaveLength(1));
    expect(bodyOf(calls("/preview-blocks")[0])).toEqual({
      values: { Reference: "Sample Reference", Party1Title: "Claimant" },
      version: "v1",
    });
  });

  it("waits 600 ms after the last change, then asks once for the latest details", async () => {
    await opened();
    await waitFor(() => expect(calls("/preview-blocks")).toHaveLength(1));
    vi.useFakeTimers();
    const reference = screen.getByLabelText(/^Reference/);

    fireEvent.change(reference, { target: { value: "A" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(reference, { target: { value: "AB" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(reference, { target: { value: "ABC" } });
    await act(() => vi.advanceTimersByTimeAsync(599));
    expect(calls("/preview-blocks")).toHaveLength(1);

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(calls("/preview-blocks")).toHaveLength(2);
    expect(bodyOf(calls("/preview-blocks")[1]).values.Reference).toBe("ABC");
  });

  it("keeps one request in flight and shows the latest answer, not an earlier one that comes back late", async () => {
    await opened();
    await waitFor(() => expect(calls("/preview-blocks")).toHaveLength(1));
    vi.useFakeTimers();
    const gates: (() => void)[] = [];
    served.blocks = (body) =>
      new Promise((resolve) => {
        gates.push(() => resolve({ data: blocksFor(body.values as never) }));
      });
    const reference = screen.getByLabelText(/^Reference/);

    fireEvent.change(reference, { target: { value: "first" } });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(calls("/preview-blocks")).toHaveLength(2);
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Updating the document")
    ).toBe(true);

    // A change while one is out: no second request until the first has answered.
    fireEvent.change(reference, { target: { value: "second" } });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(calls("/preview-blocks")).toHaveLength(2);

    await act(async () => gates[0]());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(calls("/preview-blocks")).toHaveLength(3);
    expect(bodyOf(calls("/preview-blocks")[2]).values.Reference).toBe("second");
    await act(async () => gates[1]());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(docLine("Reference: second")).toBeTruthy();
    expect(calls("/preview-blocks")).toHaveLength(3);
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Updating the document")
    ).toBe(false);
  });

  it("keeps the last document and says 'Updating the document' while a new one is made", async () => {
    await opened();
    await waitFor(() => docLine("Reference: Sample Reference"));
    let release: () => void = () => undefined;
    served.blocks = (body) =>
      new Promise((resolve) => {
        release = () => resolve({ data: blocksFor(body.values as never) });
      });
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText(/^Reference/), {
      target: { value: "later" },
    });
    await act(() => vi.advanceTimersByTimeAsync(600));

    expect(docLine("Reference: Sample Reference")).toBeTruthy();
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Updating the document")
    ).toBe(true);
    await act(async () => release());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(docLine("Reference: later")).toBeTruthy();
  });

  it("does not ask for the document while a required detail is missing, and says so", async () => {
    await opened();
    await waitFor(() => docLine("Reference: Sample Reference"));
    const before = calls("/preview-blocks").length;
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText(/^Reference/), {
      target: { value: "" },
    });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(calls("/preview-blocks")).toHaveLength(before);
    expect(
      screen.getByText(
        "The document updates once the required sample details are filled in."
      )
    ).toBeTruthy();
  });

  it("says the document needs the latest API when it has no such route, and the download still works", async () => {
    served.blocks = () => ({ error: "Not Found", status: 404 });
    const user = userEvent.setup();
    await opened({ document: false });
    expect(
      await screen.findByText(
        "The document preview needs the latest version of the API. You can still download the preview."
      )
    ).toBeTruthy();
    expect(screen.queryByText("The preview could not be made.")).toBeNull();

    await user.click(download());
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("Preview - IAC judgment.docx");
  });

  it("shows the reason, and no document, when the API refuses the document", async () => {
    served.blocks = () => ({
      error: "The hearing details do not fit the template.",
      problems: ["“Party1Title” has a choice that is not one of its options."],
      status: 400,
    });
    await opened({ document: false });
    const alert = await screen.findByText("The preview could not be made.");
    expect(alert.parentElement?.textContent).toContain(
      "“Party1Title” has a choice that is not one of its options."
    );
    expect(screen.queryByText("Decision and reasons")).toBeNull();
    expect(
      screen.queryByRole("group", { name: "Document preview" })
    ).toBeNull();
  });

  it("ignores a document that answers after the editor reopened", async () => {
    let release: () => void = () => undefined;
    let first = true;
    served.blocks = (body) => {
      if (first) {
        first = false;
        return new Promise((resolve) => {
          release = () =>
            resolve({
              data: {
                blocks: [{ kind: "paragraph", text: "From the old version" }],
                dictated_tags: [],
              },
            });
        });
      }
      return { data: blocksFor(body.values as never) };
    };
    renderStep();
    await screen.findByLabelText(/^Reference/);
    await waitFor(() => expect(calls("/preview-blocks")).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: "Save a new version" }));
    // One request is in flight: the saved version's waits for it, and the old answer is dropped.
    await waitFor(() => expect(calls("/form")).toHaveLength(2));
    await act(async () => release());
    await waitFor(() => docLine("Reference: Sample Reference"));

    expect(screen.queryByText("From the old version")).toBeNull();
    const last = calls("/preview-blocks").at(-1) as unknown[];
    expect(bodyOf(last).version).toBe("v2");
  });
});

describe("what stops the preview is said in a notice, not by a disabled button", () => {
  it("is not offered until every box has a complete field: a notice with a link, the buttons stay on, and pressing one says why", async () => {
    served.list = [{ ...TEMPLATE, problems: ["Box “Room” needs a field"] }];
    const user = userEvent.setup();
    renderStep();
    await screen.findByLabelText(/^Reference/);

    const notice = screen
      .getByText(/Link every box to a field before previewing\./)
      .closest("[data-slot='notice']") as HTMLElement;
    expect(notice.getAttribute("role")).toBe("status");
    expect(
      within(notice)
        .getByRole("link", { name: "Go to Fields" })
        .getAttribute("href")
    ).toBe("/admin/templates/t1/fields");
    expect(download().hasAttribute("disabled")).toBe(false);
    expect(
      screen
        .getByRole("button", { name: "Fill with sample answers" })
        .hasAttribute("disabled")
    ).toBe(false);

    await user.click(download());

    expect(toasts()).toContain("Link every box to a field before previewing");
    expect(document.activeElement).toBe(notice);
    expect(calls("/preview")).toHaveLength(0);
    // And no document is asked for.
    expect(calls("/preview-blocks")).toHaveLength(0);
  });

  it("waits for edits to be saved: the notice, the toast, focus on the notice, and no request", async () => {
    const user = userEvent.setup();
    await opened();
    await waitFor(() => expect(calls("/preview-blocks")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Make an edit" }));

    const notice = screen
      .getByText(
        "Save your changes first. The preview uses the saved template."
      )
      .closest("[data-slot='notice']") as HTMLElement;
    expect(download().hasAttribute("disabled")).toBe(false);
    await user.click(download());

    expect(toasts()).toContain("Save your changes first");
    expect(document.activeElement).toBe(notice);
    expect(calls("/preview")).toHaveLength(0);
  });

  it("keeps the sample details through the save, and asks again for the saved version", async () => {
    const user = userEvent.setup();
    await opened();
    const reference = screen.getByLabelText(/^Reference/);
    await user.clear(reference);
    await user.click(reference);
    await user.paste("1234/2026");

    await user.click(
      screen.getByRole("button", { name: "Save a new version" })
    );

    await waitFor(() => expect(calls("/form")).toHaveLength(2));
    await waitFor(() =>
      expect(
        (screen.getByLabelText(/^Reference/) as HTMLInputElement).value
      ).toBe("1234/2026")
    );
    await user.click(download());
    await waitFor(() => expect(calls("/preview")).toHaveLength(1));
    expect(bodyOf(calls("/preview")[0])).toEqual({
      values: { Reference: "1234/2026", Party1Title: "Claimant" },
      version: "v2",
    });
  });

  it("gives a new sample for an answer its field's new type cannot take", async () => {
    const user = userEvent.setup();
    await opened();
    served.form = () => ({
      data: formWith([
        text("Reference", true, { type: "yes_no" }),
        FORM.fields[1],
      ]),
    });
    await user.click(
      screen.getByRole("button", { name: "Save a new version" })
    );

    const yes = await screen.findByRole("radio", { name: "Yes" });
    await waitFor(() => expect(yes.getAttribute("aria-checked")).toBe("true"));
    await user.click(download());
    await waitFor(() => expect(calls("/preview")).toHaveLength(1));
    expect(bodyOf(calls("/preview")[0]).values).toEqual({
      Reference: true,
      Party1Title: "Claimant",
    });
  });

  it("keeps cleared answers unanswered through a save", async () => {
    const user = userEvent.setup();
    served.form = () => ({
      data: formWith([text("Reference", false), text("Notes", false)]),
    });
    await opened();
    await user.click(screen.getByRole("button", { name: "Clear answers" }));
    expect((screen.getByLabelText("Notes") as HTMLInputElement).value).toBe("");

    await user.click(
      screen.getByRole("button", { name: "Save a new version" })
    );
    await waitFor(() => expect(calls("/form")).toHaveLength(2));
    await screen.findByLabelText("Notes");
    await waitFor(() => expect(calls("/form")).toHaveLength(2));

    expect((screen.getByLabelText("Notes") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Reference") as HTMLInputElement).value).toBe(
      ""
    );
  });

  it("drops choices no longer offered, keeping the ones still offered", async () => {
    const user = userEvent.setup();
    const many = (offered: string[]): AvailableTemplate =>
      formWith([
        text("Reference", false),
        {
          tag: "Issues",
          label: "Issues",
          type: "multi_select",
          required: false,
          options: offered.map((o) => ({ value: o, label: o })),
        },
      ]);
    served.form = () => ({ data: many(["A", "B", "C"]) });
    await opened();
    // Sample: the first option.
    await user.click(screen.getByRole("checkbox", { name: "B" }));
    await user.click(
      screen.getByRole("button", { name: "Save a new version" })
    );
    served.form = () => ({ data: many(["A", "C"]) });
    await user.click(
      screen.getByRole("button", { name: "Save a new version" })
    );
    await waitFor(() => expect(calls("/form")).toHaveLength(3));
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "B" })).toBeNull()
    );

    await user.click(download());
    await waitFor(() => expect(calls("/preview")).toHaveLength(1));
    expect(bodyOf(calls("/preview")[0]).values.Issues).toEqual(["A"]);
  });

  it("ignores a form that answers after the editor reopened", async () => {
    let release: () => void = () => undefined;
    let first = true;
    served.form = () => {
      if (first) {
        first = false;
        return new Promise((resolve) => {
          release = () =>
            resolve({
              data: formWith([
                text("Reference", false, { label: "Old label" }),
              ]),
            });
        });
      }
      return {
        data: formWith([text("Reference", false, { label: "New label" })]),
      };
    };
    renderStep();
    await waitFor(() => expect(calls("/form")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Save a new version" }));
    await screen.findByLabelText("New label");

    await act(async () => release());

    expect(screen.queryByLabelText("Old label")).toBeNull();
    expect(screen.getByLabelText("New label")).toBeTruthy();
  });
});

describe("what goes wrong, in plain words", () => {
  it("says why the sample details form could not be opened", async () => {
    served.form = () => ({ error: "Failed to fetch" });
    renderStep();
    const alert = await screen.findByText("The preview could not be made.");
    expect(alert.parentElement?.getAttribute("role")).toBe("alert");
    expect(alert.parentElement?.textContent).toContain(
      "BenchNotes could not be reached to make the preview. Check your connection and try again."
    );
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
      "a page that is not the API's (the firewall's)",
      { error: "HTTP error! status: 403", status: 403 },
      "BenchNotes could not make the preview (error 403). Try again, and if it keeps failing, contact the BenchNotes team.",
    ],
    [
      "no answer at all",
      { error: "Failed to fetch" },
      "BenchNotes could not be reached to make the preview. Check your connection and try again.",
    ],
  ])("says why the download failed: %s", async (_, answer, shown) => {
    served.preview = () => answer;
    const user = userEvent.setup();
    await opened();
    await user.click(download());

    const alert = await screen.findByText("The preview could not be made.");
    expect(alert.parentElement?.textContent).toContain(shown);
    expect(saved).toEqual([]);
  });
});

describe("the required sample details", () => {
  it("asks for them before making a preview: a summary with links, focus on it, and the inline message", async () => {
    const user = userEvent.setup();
    await opened();
    await user.clear(screen.getByLabelText(/^Reference/));
    await user.click(download());

    const summary = screen
      .getByRole("heading", {
        name: "Fill in the required sample details first",
      })
      .closest("[role='alert']") as HTMLElement;
    expect(summary.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(summary);
    expect(screen.getByText("Reference is required")).toBeTruthy();
    expect(calls("/preview")).toHaveLength(0);

    // The link goes to the field.
    await user.click(within(summary).getByRole("link", { name: "Reference" }));
    expect(document.activeElement).toBe(screen.getByLabelText(/^Reference/));
  });

  it("lists up to six as links and says how many more", async () => {
    const user = userEvent.setup();
    served.form = () => ({
      data: formWith(
        ["A", "B", "C", "D", "E", "F", "G", "H"].map((tag) => text(tag))
      ),
    });
    await opened({ label: /^A/, document: false });
    await user.click(screen.getByRole("button", { name: "Clear answers" }));
    await user.click(download());

    const summary = screen
      .getByRole("heading", {
        name: "Fill in the required sample details first",
      })
      .closest("[role='alert']") as HTMLElement;
    expect(
      within(summary)
        .getAllByRole("link")
        .map((l) => l.textContent)
    ).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(summary.textContent).toContain("and 2 more");
  });

  it("goes away when the details are edited", async () => {
    const user = userEvent.setup();
    await opened();
    const reference = screen.getByLabelText(/^Reference/);
    await user.clear(reference);
    await user.click(download());
    await user.type(reference, "x");
    expect(
      screen.queryByRole("heading", {
        name: "Fill in the required sample details first",
      })
    ).toBeNull();
  });
});

describe("what a screen reader is told", () => {
  it("puts 'Error: ' in front of the tab title while the required-details summary is on show, and takes it off when it goes", async () => {
    const user = userEvent.setup();
    await opened();
    await waitFor(() =>
      expect(document.title).toBe("IAC judgment – Preview – BenchNotes")
    );
    const reference = screen.getByLabelText(/^Reference/);
    await user.clear(reference);
    await user.click(download());
    await waitFor(() =>
      expect(document.title).toBe("Error: IAC judgment – Preview – BenchNotes")
    );

    await user.type(reference, "x");
    await waitFor(() =>
      expect(document.title).toBe("IAC judgment – Preview – BenchNotes")
    );
  });

  it("puts 'Error: ' in front of the tab title while the preview could not be made", async () => {
    served.blocks = () => ({
      error: "The hearing details do not fit the template.",
      problems: ["Not one of its options."],
      status: 400,
    });
    await opened({ document: false });
    await screen.findByText("The preview could not be made.");
    await waitFor(() =>
      expect(document.title).toBe("Error: IAC judgment – Preview – BenchNotes")
    );
  });

  it("says 'Making the preview' in a status while the Word file is made, and nothing before or after", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    served.preview = () =>
      new Promise((resolve) => {
        release = () => resolve({ data: new Blob(["docx"]), status: 200 });
      }) as unknown as Record<string, unknown>;
    await opened();
    const status = () =>
      document.querySelector("[data-slot='making-status']") as HTMLElement;
    expect(status().getAttribute("role")).toBe("status");
    expect(status().textContent).toBe("");

    await user.click(download());
    await waitFor(() =>
      expect(status().textContent).toBe("Making the preview")
    );
    expect(status().className).toContain("sr-only");

    await act(async () => release());
    await waitFor(() => expect(status().textContent).toBe(""));
  });
});

describe("the pure parts", () => {
  const block = (
    kind: PreviewBlock["kind"],
    extra: Partial<PreviewBlock> = {}
  ): PreviewBlock => ({ kind, text: kind, ...extra });

  it("groups consecutive list items and table rows, and leaves a dictated block alone", () => {
    const groups = groupBlocks([
      block("paragraph"),
      block("list_item"),
      block("list_item"),
      block("table_row"),
      block("table_row"),
      block("list_item", { dictated: true }),
      block("list_item"),
    ]);
    expect(groups.map((g) => g.type)).toEqual([
      "block",
      "list",
      "table",
      "block",
      "list",
    ]);
  });

  it("fits kept details to a form, and clears every field", () => {
    const form = formWith([text("A", false), text("B", false)]);
    expect(detailsFittingForm(form, { A: "kept", B: undefined })).toEqual({
      A: "kept",
      B: undefined,
    });
    expect(detailsFittingForm(form, {}).A).toBe("Sample A");
    expect(clearedDetails(form)).toEqual({ A: undefined, B: undefined });
  });
});
