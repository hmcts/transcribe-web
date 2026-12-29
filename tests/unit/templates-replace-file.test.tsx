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
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import TemplatesLayout from "@/app/admin/templates/layout";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { boxesWithNoField, uploadedToast } from "@/lib/template-replace";
import type {
  AdminTemplate,
  TemplateBox,
  TemplateField,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-23, S-6.10: "Upload a new file" for a template that exists. The new file
// keeps each field's settings where the box tag matches; the boxes it adds have no field yet.

let pathname = "/admin/templates/t1/fields";
let versioning = false;
const push = vi.fn();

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
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  // The combined value the Templates screens read (off while templates_redesign is off).
  useTemplateVersioning: () => versioning,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => pathname,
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

const box = (key: string): TemplateBox => ({
  key,
  label: key,
  kind: "text",
  options: [],
  count: 1,
});

const TEMPLATE: AdminTemplate = {
  id: "t1",
  name: "Case directions",
  service: null,
  file_name: "Case directions.docx",
  stage: "test",
  sign_off: null,
  boxes: [box("Reference"), box("Notes")],
  fields: [
    field("Reference", { label: "Case reference" }),
    field("Notes", { label: "Notes for the file", required: false }),
  ],
  problems: [],
  version: "v1",
  shared_as_base: false,
};

/** What the API answers to a new file: the template again, with one box more. */
const REPLACED: AdminTemplate = {
  ...TEMPLATE,
  file_name: "Case directions v2.docx",
  stage: "draft",
  boxes: [...TEMPLATE.boxes, box("Costs"), box("Venue")],
  problems: [
    "The box “Costs” (Costs) has no field linked to it.",
    "The box “Venue” (Venue) has no field linked to it.",
  ],
  version: "v2",
};

type ApiAnswer = Parameters<typeof request.mockResolvedValue>[0];

/** A small fake of the API's template routes; `post` answers a new file. */
function serve(
  post: () => ApiAnswer | Promise<ApiAnswer> = () => ({ data: REPLACED })
) {
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<ApiAnswer> => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions/IAC/templates" && method === "GET")
        return { data: [TEMPLATE] };
      if (endpoint === "/admin/jurisdictions/IAC/content-lists")
        return { data: [] };
      if (
        endpoint.startsWith("/admin/jurisdictions/IAC/templates?") &&
        method === "POST"
      )
        return post();
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const posts = () => request.mock.calls.filter(([, o]) => o?.method === "POST");

/** What the provider holds, and a way to make an edit, for the tests that read it. */
function Probe() {
  const t = useTemplates();
  return (
    <div>
      <p data-testid="unsaved">{String(t.unsaved)}</p>
      <p data-testid="busy">{String(t.busy)}</p>
      <p data-testid="box-focus">{t.boxFocus ?? "none"}</p>
      <p data-testid="file">{t.current?.file_name}</p>
      <button
        type="button"
        onClick={() =>
          t.setWorking((d) => ({
            ...d,
            fields: d.fields.map((f) =>
              f.tag === "Reference" ? { ...f, label: "Edited" } : f
            ),
          }))
        }
      >
        Make an edit
      </button>
      <button type="button" onClick={() => t.setBoxFocus("Notes")}>
        Ask for Notes
      </button>
      <button type="button" onClick={() => t.setBoxFocus("Missing")}>
        Ask for Missing
      </button>
    </div>
  );
}

async function open(body: React.ReactNode = <Probe />) {
  const view = render(
    <>
      <LiveRegions />
      <TemplatesLayout>
        <TemplateLayout>{body}</TemplateLayout>
      </TemplatesLayout>
    </>
  );
  await screen.findByRole("heading", { level: 1 });
  return view;
}

const uploadButton = () =>
  screen.getByRole("button", { name: "Upload a new file" });
const fileInput = () => screen.getByLabelText("New file for this template");
const text = (id: string) => screen.getByTestId(id).textContent;

function pickFile(file = new File(["x"], "v2.docx")) {
  fireEvent.change(fileInput(), { target: { files: [file] } });
  return file;
}

let picker: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  request.mockReset();
  push.mockReset();
  pathname = "/admin/templates/t1/fields";
  versioning = false;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  picker = vi
    .spyOn(HTMLInputElement.prototype, "click")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the words", () => {
  it("lists the boxes no field fills, in file order", () => {
    expect(boxesWithNoField(TEMPLATE)).toEqual([]);
    expect(boxesWithNoField(REPLACED).map((b) => b.key)).toEqual([
      "Costs",
      "Venue",
    ]);
  });

  it("says every field kept its settings, and nothing more when no box is new", () => {
    expect(
      uploadedToast(
        { ...TEMPLATE, version: "v2" },
        {
          before: TEMPLATE,
          versioning: false,
        }
      )
    ).toBe("New file uploaded. Every field kept its settings.");
  });

  it("says how many new boxes to link and that the template is a draft again", () => {
    expect(
      uploadedToast(REPLACED, { before: TEMPLATE, versioning: false })
    ).toBe(
      "New file uploaded. Every field kept its settings. Link its 2 new boxes. It is a draft again until you do."
    );
    expect(
      uploadedToast(
        { ...REPLACED, boxes: [...TEMPLATE.boxes, box("Costs")] },
        { before: TEMPLATE, versioning: false }
      )
    ).toContain("Link its 1 new box. ");
  });

  it("does not say ‘again’ for a template that was a draft already", () => {
    expect(
      uploadedToast(REPLACED, {
        before: { ...TEMPLATE, stage: "draft" },
        versioning: false,
      })
    ).toBe(
      "New file uploaded. Every field kept its settings. Link its 2 new boxes. It stays a draft until you do."
    );
  });

  it("under versioning says judges keep the live version, as the API numbers it", () => {
    expect(
      uploadedToast(
        { ...REPLACED, stage: "live", live_version: 7 },
        { before: TEMPLATE, versioning: true }
      )
    ).toBe(
      "New file uploaded. Every field kept its settings. Link its 2 new boxes. Judges keep using version 7."
    );
    // With the flag off, or no live version from the API, nothing about versions is said.
    expect(
      uploadedToast(
        { ...REPLACED, live_version: 7 },
        { before: TEMPLATE, versioning: false }
      )
    ).not.toContain("version 7");
    expect(
      uploadedToast(REPLACED, { before: TEMPLATE, versioning: true })
    ).not.toContain("Judges keep");
  });
});

describe("the Upload a new file button", () => {
  it("is in the header, between History and Delete, with a named, .docx-only file input", async () => {
    serve();
    await open();
    const header = uploadButton().closest("header") as HTMLElement;
    const names = within(header)
      .getAllByRole("button")
      .map((b) => b.textContent?.trim());
    expect(names).toEqual(["History", "Upload a new file", "Delete template…"]);
    expect(fileInput().getAttribute("type")).toBe("file");
    expect(fileInput().getAttribute("accept")).toBe(
      ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
  });

  it("opens the file picker at once when nothing is unsaved", async () => {
    serve();
    const user = userEvent.setup();
    await open();
    await user.click(uploadButton());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(picker).toHaveBeenCalledTimes(1);
  });
});

describe("unsaved changes", () => {
  async function withEdit() {
    serve();
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Make an edit" }));
    expect(text("unsaved")).toBe("true");
    return user;
  }

  it("asks before a new file drops unsaved edits, in a dialog", async () => {
    const user = await withEdit();
    await user.click(uploadButton());
    const dialog = screen.getByRole("alertdialog", {
      name: "Save your changes first?",
    });
    expect(dialog.textContent).toContain(
      "Uploading a new file keeps each field’s settings where the box names match. Unsaved changes would be lost."
    );
    expect(
      within(dialog).getByRole("button", { name: "Discard changes and upload" })
    ).toBeTruthy();
    // The picker is not open yet.
    expect(picker).not.toHaveBeenCalled();
  });

  it("Cancel and Esc open no picker, keep the edits and give focus back to the button", async () => {
    const user = await withEdit();
    await user.click(uploadButton());
    expect(screen.getByRole("button", { name: "Cancel" })).toBe(
      document.activeElement
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(uploadButton());

    await user.click(uploadButton());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(uploadButton());
    expect(picker).not.toHaveBeenCalled();
    expect(text("unsaved")).toBe("true");
    expect(posts()).toHaveLength(0);
  });

  it("Discard changes and upload opens the picker, and the edits go only when the file is taken", async () => {
    const user = await withEdit();
    await user.click(uploadButton());
    await user.click(
      screen.getByRole("button", { name: "Discard changes and upload" })
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(picker).toHaveBeenCalledTimes(1);
    // Cancelling the native picker leaves everything as it was.
    expect(text("unsaved")).toBe("true");

    pickFile();
    await waitFor(() => expect(text("file")).toBe("Case directions v2.docx"));
    expect(text("unsaved")).toBe("false");
  });
});

describe("the upload", () => {
  it("sends the file as the raw body, naming the version it was made from", async () => {
    serve();
    await open();
    const file = pickFile();
    await waitFor(() => expect(posts()).toHaveLength(1));
    const [endpoint, options] = posts()[0];
    expect(endpoint).toBe(
      `/admin/jurisdictions/IAC/templates?${new URLSearchParams({ replace: "t1", version: "v1" })}`
    );
    expect(options?.body).toBe(file);
    expect(options?.headers).toMatchObject({
      "Content-Type": "application/octet-stream",
      "X-Upload-Filename": "v2.docx",
    });
  });

  it("locks the editor while the upload runs, and the button does nothing a second time", async () => {
    let finish: (answer: ApiAnswer) => void = () => undefined;
    serve(() => new Promise<ApiAnswer>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    await open();
    pickFile();
    await waitFor(() => expect(text("busy")).toBe("true"));
    expect(uploadButton().getAttribute("aria-disabled")).toBe("true");
    await user.click(uploadButton());
    expect(picker).not.toHaveBeenCalled();
    pickFile(new File(["y"], "again.docx"));
    expect(posts()).toHaveLength(1);

    await act(async () => finish({ data: REPLACED }));
    await waitFor(() => expect(text("busy")).toBe("false"));
    expect(uploadButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("reopens the editor from the API's copy and says what to do about the new boxes", async () => {
    serve();
    await open();
    pickFile();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith(
      "New file uploaded. Every field kept its settings. Link its 2 new boxes. It is a draft again until you do."
    );
    expect(text("file")).toBe("Case directions v2.docx");
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("toasts the plain sentence when the file adds no box", async () => {
    serve(() => ({ data: { ...TEMPLATE, version: "v2" } }));
    await open();
    pickFile();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(
      "New file uploaded. Every field kept its settings."
    );
    expect(text("box-focus")).toBe("none");
  });

  it("under versioning tells a Live template's person that judges keep the live version", async () => {
    versioning = true;
    serve(() => ({
      data: { ...REPLACED, stage: "live", live_version: 3, version_number: 4 },
    }));
    await open();
    pickFile();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(
      "New file uploaded. Every field kept its settings. Link its 2 new boxes. Judges keep using version 3."
    );
  });

  it("asks the Fields step to select and focus the first new box", async () => {
    serve();
    await open();
    pickFile();
    await waitFor(() => expect(text("box-focus")).toBe("Costs"));
    expect(push).not.toHaveBeenCalled();
  });

  it("from the Preview step goes to the Fields step for the new box", async () => {
    pathname = "/admin/templates/t1/preview";
    serve();
    await open();
    pickFile();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/templates/t1/fields")
    );
    expect(text("box-focus")).toBe("Costs");
  });

  it("stays on the Preview step when the file adds no box", async () => {
    pathname = "/admin/templates/t1/preview";
    serve(() => ({ data: { ...TEMPLATE, version: "v2" } }));
    await open();
    pickFile();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the API's words for a refused file and leaves the editor as it was", async () => {
    serve(() => ({
      error: "That file is not a Word document.",
      status: 400,
    }));
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Make an edit" }));
    // The edit is unsaved, so the dialog is asked first.
    await user.click(uploadButton());
    await user.click(
      screen.getByRole("button", { name: "Discard changes and upload" })
    );
    pickFile(new File(["x"], "notes.txt"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith(
      "That file is not a Word document."
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(text("file")).toBe("Case directions.docx");
    expect(text("unsaved")).toBe("true");
    expect(text("busy")).toBe("false");
  });

  it("refuses a file over the limit before sending it", async () => {
    serve();
    await open();
    const big = new File(["x"], "big.docx");
    Object.defineProperty(big, "size", { value: 3 * 1024 * 1024 });
    pickFile(big);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith("The file is larger than 2 MB.");
    expect(posts()).toHaveLength(0);
  });

  it("says a change made meanwhile in the API's words", async () => {
    serve(() => ({
      error: "This template was changed meanwhile. Reload it and try again.",
      status: 409,
    }));
    await open();
    pickFile();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This template was changed meanwhile. Reload it and try again."
      )
    );
  });

  it("says so when the API cannot be reached", async () => {
    serve(() => {
      throw new Error("Failed to fetch");
    });
    await open();
    pickFile();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "BenchNotes could not be reached. Check your connection and try again."
      )
    );
  });
});

describe("the Fields step", () => {
  it("selects and focuses the box a new file asked for, once", async () => {
    serve();
    const user = userEvent.setup();
    await open(
      <>
        <Probe />
        <FieldsPage />
      </>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    await user.click(screen.getByRole("button", { name: "Ask for Notes" }));
    // The select button of the row, not its Move up / Move down buttons (templates-19).
    const row = await screen.findByRole("button", {
      name: (accessible) =>
        !accessible.startsWith("Move ") &&
        /Notes for the file/.test(accessible),
    });
    await waitFor(() => expect(row.getAttribute("aria-current")).toBe("true"));
    expect(document.activeElement).toBe(row);
    expect(
      screen.getByRole("heading", { level: 2, name: "Notes for the file" })
    ).toBeTruthy();
    // Taken once.
    expect(text("box-focus")).toBe("none");
  });

  it("after a new file with new boxes, lists them first, selects and focuses the first, and Create field fills it", async () => {
    serve(() => ({
      data: {
        ...REPLACED,
        proposals: {
          Costs: field("Costs", { label: "Costs order", type: "text" }),
        },
        problem_items: [
          { tag: "Costs", setting: "field", message: REPLACED.problems[0] },
          { tag: "Venue", setting: "field", message: REPLACED.problems[1] },
        ],
      },
    }));
    const user = userEvent.setup();
    await open(
      <>
        <Probe />
        <FieldsPage />
      </>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    pickFile();
    const costs = await screen.findByRole("button", { name: /^Costs/ });
    await waitFor(() =>
      expect(costs.getAttribute("aria-current")).toBe("true")
    );
    expect(document.activeElement).toBe(costs);
    expect(text("box-focus")).toBe("none");
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Boxes with no field yet2",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Costs" })
    ).toBeTruthy();
    // The summary lists what the API says, a link each.
    expect(
      screen
        .getAllByRole("link")
        .map((a) => a.textContent)
        .filter((t) => t?.includes("no field linked"))
    ).toEqual(REPLACED.problems);
    expect(
      (document.getElementById("te-newlabel") as HTMLInputElement).value
    ).toBe("Costs order");
    await user.click(screen.getByRole("button", { name: "Create field" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById("te-label"))
    );
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Boxes with no field yet1",
      })
    ).toBeTruthy();
  });

  it("drops a request for a box the template does not have", async () => {
    serve();
    const user = userEvent.setup();
    await open(
      <>
        <Probe />
        <FieldsPage />
      </>
    );
    await screen.findByRole("heading", { level: 2, name: "Case reference" });
    await user.click(screen.getByRole("button", { name: "Ask for Missing" }));
    await waitFor(() => expect(text("box-focus")).toBe("none"));
    expect(
      screen
        .getByRole("button", {
          name: (accessible) =>
            !accessible.startsWith("Move ") &&
            /Case reference/.test(accessible),
        })
        .getAttribute("aria-current")
    ).toBe("true");
  });
});
