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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TemplatesLayout from "@/app/admin/templates/layout";
import NewPage from "@/app/admin/templates/new/page";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { takeFieldsSummaryFocus } from "@/lib/template-upload";
import {
  type AdminTemplate,
  type TemplateInspection,
  TemplateRefusedError,
} from "@/lib/templates-api";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-15: the Upload page says what it found, then names and creates.

const push = vi.fn();
const replace = vi.fn();
const fetchTemplates = vi.fn();
const inspectTemplateFile = vi.fn();
const uploadTemplate = vi.fn();
const saveTemplate = vi.fn();
const announce = vi.fn();
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  message: vi.fn(),
}));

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
  useRouter: () => ({ push, replace }),
  usePathname: () => "/admin/templates/new",
  useParams: () => ({}),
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
vi.mock("@/lib/toast", () => ({ toast }));
vi.mock("@/lib/announce", () => ({
  announce: (...args: unknown[]) => announce(...args),
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  inspectTemplateFile: (...args: unknown[]) => inspectTemplateFile(...args),
  uploadTemplate: (...args: unknown[]) => uploadTemplate(...args),
  saveTemplate: (...args: unknown[]) => saveTemplate(...args),
}));

const docx = (name = "iac-bail-decision-v1.docx", size = 43_008) => {
  const file = new File(["x"], name, {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

const inspection = (
  extra: Partial<TemplateInspection> = {}
): TemplateInspection => ({
  file_name: "iac-bail-decision-v1.docx",
  size: 43_008,
  name_suggestion: "Bail decision",
  boxes: [
    ...["a", "b", "c", "d", "e", "f"].map((key) => ({
      key,
      label: key,
      kind: "text" as const,
      count: 1,
    })),
    ...["g", "h"].map((key) => ({
      key,
      label: key,
      kind: "dropdown" as const,
      count: 1,
    })),
    { key: "i", label: "i", kind: "date" as const, count: 1 },
  ],
  counts: { text: 6, dropdown: 2, date: 1 },
  proposals: { f: { type: "dictated" } },
  ...extra,
});

const created = (extra: Partial<AdminTemplate> = {}): AdminTemplate => ({
  id: "new1",
  name: "Bail decision",
  service: null,
  file_name: "iac-bail-decision-v1.docx",
  stage: "draft",
  sign_off: null,
  boxes: [],
  fields: [],
  problems: [],
  version: "v1",
  ...extra,
});

const refusal = (message: string, status: number) =>
  new TemplateRefusedError(message, [], status);

function renderPage() {
  return render(
    <TemplatesLayout>
      <NewPage />
    </TemplatesLayout>
  );
}

/** Choose a file as the browser does: the hidden input changes. */
async function chooseFile(file = docx()) {
  const input = await screen.findByTestId("template-file-input");
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
}

const nameInput = () =>
  screen.getByRole("textbox", { name: "Name judges choose it by" });

beforeEach(() => {
  for (const fn of [
    push,
    replace,
    fetchTemplates,
    inspectTemplateFile,
    uploadTemplate,
    saveTemplate,
    announce,
  ]) {
    fn.mockReset();
  }
  for (const fn of Object.values(toast)) fn.mockReset();
  fetchTemplates.mockResolvedValue([]);
  inspectTemplateFile.mockResolvedValue(inspection());
  uploadTemplate.mockResolvedValue(created());
  document.title = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("before a file", () => {
  it("explains how to make the Word file before it asks for one", async () => {
    renderPage();
    const guidance = await screen.findByText(
      /Make the document in Word first\./
    );
    expect(guidance.textContent).toContain(
      "Put a content control (Developer tab → Controls) wherever BenchNotes should fill something in"
    );
    const tag = within(guidance).getByText("CaseNumber");
    expect(tag.className).toContain("font-mono");
    const choose = screen.getByRole("button", { name: "Choose file" });
    expect(
      guidance.compareDocumentPosition(choose) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(inspectTemplateFile).not.toHaveBeenCalled();
    expect(uploadTemplate).not.toHaveBeenCalled();
    // Nothing is announced or alerted before there is something to say.
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the page's own h1, breadcrumb and title", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Choose file" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Upload a Word template"
    );
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Drop a .docx file here, or choose one",
      })
    ).toBeTruthy();
    await waitFor(() =>
      expect(document.title).toBe("Upload a Word template – BenchNotes")
    );
  });

  it("describes Choose file by the format hint, which reads the limit from the API", async () => {
    renderPage();
    const choose = await screen.findByRole("button", { name: "Choose file" });
    expect(choose.getAttribute("aria-describedby")).toBe("tfmt");
    expect(document.getElementById("tfmt")?.textContent).toBe(
      "Word documents only (.docx), up to 2 MB"
    );
    expect(choose.getAttribute("aria-describedby")).toBe(
      document.getElementById("tfmt")?.id
    );
  });

  it("opens the file picker from the button, with the keyboard too", async () => {
    const click = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderPage();
    const choose = await screen.findByRole("button", { name: "Choose file" });
    await user.click(choose);
    expect(click).toHaveBeenCalledTimes(1);
    choose.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(click).toHaveBeenCalledTimes(3);
    // The picker takes Word documents.
    const input = screen.getByTestId("template-file-input");
    expect(input.getAttribute("accept")).toContain(".docx");
  });

  it("makes the button the page's first thing to Tab to, with a Cancel-free page", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("button", { name: "Choose file" });
    // Past Manage's menu and the breadcrumb link, the next stop is the button.
    const menu = screen.getByRole("navigation", { name: "Manage" });
    within(menu).getAllByRole("link").at(-1)?.focus();
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Templates");
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose file" })
    );
  });
});

describe("a file that BenchNotes can use", () => {
  it("says it is checking, then what it found, and creates nothing", async () => {
    let finish: (value: TemplateInspection) => void = () => undefined;
    inspectTemplateFile.mockReturnValue(
      new Promise<TemplateInspection>((resolve) => {
        finish = resolve;
      })
    );
    renderPage();
    await chooseFile();
    expect(screen.getByRole("status").textContent).toBe("Checking your file");
    expect(inspectTemplateFile).toHaveBeenCalledWith("IAC", expect.any(File));
    await act(async () => finish(inspection()));

    expect(screen.queryByText("Checking your file")).toBeNull();
    expect(screen.getByText("iac-bail-decision-v1.docx")).toBeTruthy();
    expect(screen.getByText("42 KB · Word document")).toBeTruthy();
    const found = screen
      .getAllByRole("status")
      .find((el) => el.textContent?.includes("We found"));
    expect(found?.textContent).toBe(
      "We found 9 boxes: 5 text, 2 dropdowns, 1 date and 1 that looks like a dictated section. We’ve suggested a type for each. You’ll check them next."
    );
    expect(announce).toHaveBeenCalledWith("File chosen. We found 9 boxes.");
    expect(uploadTemplate).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The drop area has gone: the file row replaced it.
    expect(screen.queryByRole("button", { name: "Choose file" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Choose a different file" })
    ).toBeTruthy();
  });

  it("prefills the name with the suggestion, takes focus there, and offers an optional service", async () => {
    renderPage();
    await chooseFile();
    await waitFor(() => expect(document.activeElement).toBe(nameInput()));
    expect((nameInput() as HTMLInputElement).value).toBe("Bail decision");
    expect(nameInput().getAttribute("maxlength")).toBe("200");
    const service = screen.getByRole("textbox", { name: /^Service/ });
    expect(service.getAttribute("maxlength")).toBe("200");
    expect(screen.getByText("(optional)")).toBeTruthy();
    expect(
      screen.getByText(
        "Shown next to the name if you have several with one name"
      )
    ).toBeTruthy();
    expect(service.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Cancel" }).getAttribute("href")
    ).toBe("/admin/templates");
    expect(
      screen.getByRole("button", { name: "Set up the fields" })
    ).toBeTruthy();
  });

  it("gets the singular right for one box", async () => {
    inspectTemplateFile.mockResolvedValue(
      inspection({
        boxes: [{ key: "a", label: "a", kind: "date", count: 1 }],
        counts: { text: 0, dropdown: 0, date: 1 },
        proposals: {},
      })
    );
    renderPage();
    await chooseFile();
    expect(
      (await screen.findAllByRole("status")).some(
        (el) =>
          el.textContent ===
          "We found 1 box: 1 date. We’ve suggested a type for each. You’ll check them next."
      )
    ).toBe(true);
    expect(announce).toHaveBeenCalledWith("File chosen. We found 1 box.");
  });

  it("tabs through the form in reading order, and back to the file row", async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseFile();
    await waitFor(() => expect(document.activeElement).toBe(nameInput()));
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: /^Service/ })
    );
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Cancel" })
    );
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Set up the fields" })
    );
    for (let i = 0; i < 4; i += 1) await user.tab({ shift: true });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose a different file" })
    );
  });

  it("goes back to the drop area from Choose a different file, with focus on Choose file", async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseFile();
    await user.click(
      screen.getByRole("button", { name: "Choose a different file" })
    );
    const choose = screen.getByRole("button", { name: "Choose file" });
    expect(document.activeElement).toBe(choose);
    expect(screen.queryByText(/We found/)).toBeNull();
    expect(uploadTemplate).not.toHaveBeenCalled();
  });

  it("ignores an answer for a file that is no longer the chosen one", async () => {
    let first: (value: TemplateInspection) => void = () => undefined;
    inspectTemplateFile.mockReturnValueOnce(
      new Promise<TemplateInspection>((resolve) => {
        first = resolve;
      })
    );
    renderPage();
    await chooseFile(docx("first.docx"));
    // The button is busy: a second choice while checking is ignored.
    await chooseFile(docx("second.docx"));
    expect(inspectTemplateFile).toHaveBeenCalledTimes(1);
    await act(async () => first(inspection()));
    expect(screen.getByText("iac-bail-decision-v1.docx")).toBeTruthy();
  });

  it("takes a file dropped on the area", async () => {
    renderPage();
    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Drop a .docx file here, or choose one",
    });
    await act(async () => {
      fireEvent.drop(heading.parentElement as HTMLElement, {
        dataTransfer: { files: [docx()] },
      });
    });
    expect(inspectTemplateFile).toHaveBeenCalledTimes(1);
    await screen.findByText(/We found 9 boxes/);
  });

  it("refuses several files dropped at once, and checks none", async () => {
    renderPage();
    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Drop a .docx file here, or choose one",
    });
    await act(async () => {
      fireEvent.drop(heading.parentElement as HTMLElement, {
        dataTransfer: { files: [docx("a.docx"), docx("b.docx")] },
      });
    });
    expect(inspectTemplateFile).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Choose one Word document at a time."
    );
  });
});

describe("a file that cannot be used", () => {
  it.each([
    ["not a .docx", "Upload a Word document (.docx).", 400],
    ["not a Word document", "That file is not a Word document.", 400],
    ["empty", "That file is not a Word document.", 400],
    ["too large (the API's 413)", "The file is larger than 2 MB.", 413],
    ["no content controls", "The document has no content controls.", 400],
  ])("shows the API's words for a file that is %s, creates nothing and shows no form", async (_label, message, status) => {
    inspectTemplateFile.mockRejectedValue(refusal(message, status));
    renderPage();
    await chooseFile();

    const summary = await screen.findByRole("alert");
    expect(summary.getAttribute("tabindex")).toBe("-1");
    expect(
      within(summary).getByRole("heading", { name: "There’s a problem" })
    ).toBeTruthy();
    expect(within(summary).getByRole("link").textContent).toBe(message);
    await waitFor(() => expect(document.activeElement).toBe(summary));
    expect(document.title).toBe("Error: Upload a Word template – BenchNotes");

    expect(uploadTemplate).not.toHaveBeenCalled();
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("textbox", { name: "Name judges choose it by" })
    ).toBeNull();
    expect(screen.queryByText(/We found/)).toBeNull();
    // The summary's link goes to the button that chooses another file.
    fireEvent.click(within(summary).getByRole("link"));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose file" })
    );
  });

  it("refuses a file over the limit without sending it", async () => {
    renderPage();
    await chooseFile(docx("big.docx", 3 * 1024 * 1024));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The file is larger than 2 MB."
    );
    expect(inspectTemplateFile).not.toHaveBeenCalled();
    expect(uploadTemplate).not.toHaveBeenCalled();
  });

  it("says when BenchNotes could not be reached", async () => {
    inspectTemplateFile.mockRejectedValue(new TypeError("Failed to fetch"));
    renderPage();
    await chooseFile();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "BenchNotes could not be reached. Check your connection and try again."
    );
    expect(uploadTemplate).not.toHaveBeenCalled();
  });

  it("clears the problem when another file is chosen", async () => {
    inspectTemplateFile.mockRejectedValueOnce(
      refusal("Upload a Word document (.docx).", 400)
    );
    renderPage();
    await chooseFile(docx("notes.txt"));
    await screen.findByRole("alert");
    await chooseFile();
    await screen.findByText(/We found 9 boxes/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Upload a Word template – BenchNotes");
  });
});

describe("naming and creating", () => {
  it("sends the name and the service, then opens the Fields step with the toast", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockResolvedValue(
      created({ id: "t9", name: "Bail ruling" })
    );
    renderPage();
    await chooseFile();
    await user.clear(nameInput());
    await user.type(nameInput(), "  Bail ruling  ");
    await user.type(
      screen.getByRole("textbox", { name: /^Service/ }),
      "Protection appeals"
    );
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));

    expect(uploadTemplate).toHaveBeenCalledTimes(1);
    const [code, file, replace, named] = uploadTemplate.mock.calls[0];
    expect(code).toBe("IAC");
    expect(file.name).toBe("iac-bail-decision-v1.docx");
    expect(replace).toBeUndefined();
    expect(named).toEqual({
      name: "Bail ruling",
      service: "Protection appeals",
    });
    expect(toast.success).toHaveBeenCalledWith(
      "Uploaded as a draft. Check its fields, then make it available to judges."
    );
    expect(push).toHaveBeenCalledWith("/admin/templates/t9/fields");
    // No problems: the Fields step has no summary to focus.
    expect(takeFieldsSummaryFocus("t9")).toBe(false);
  });

  it("asks the Fields step to focus its error summary when the template has problems", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockResolvedValue(
      created({ id: "t7", problems: ["Box “Surety” needs a field"] })
    );
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    expect(push).toHaveBeenCalledWith("/admin/templates/t7/fields");
    expect(takeFieldsSummaryFocus("t7")).toBe(true);
  });

  it("submits with Enter in the name field", async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseFile();
    await user.type(nameInput(), "{Enter}");
    expect(uploadTemplate).toHaveBeenCalledTimes(1);
  });

  it("does not send twice while it is on its way", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockReturnValue(new Promise(() => undefined));
    renderPage();
    await chooseFile();
    const submit = screen.getByRole("button", { name: "Set up the fields" });
    await user.click(submit);
    await user.click(submit);
    expect(uploadTemplate).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Setting up the fields…").getAttribute("role")
    ).toBe("status");
  });

  it("asks for a name when it is empty or blank: summary link and an inline error, nothing created", async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseFile();
    await user.clear(nameInput());
    await user.type(nameInput(), "   ");
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));

    const summary = await screen.findByRole("alert");
    const link = within(summary).getByRole("link", {
      name: "Enter a name for the template",
    });
    expect(
      screen.getAllByText("Enter a name for the template").length
    ).toBeGreaterThanOrEqual(2);
    expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    expect(uploadTemplate).not.toHaveBeenCalled();
    expect(document.title).toBe("Error: Upload a Word template – BenchNotes");

    fireEvent.click(link);
    expect(document.activeElement).toBe(nameInput());

    // Typing clears the error.
    await user.type(nameInput(), "Bail");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a duplicate name under the name field, in the API's words, and lets it be changed", async () => {
    const user = userEvent.setup();
    const text =
      "There is already a template called “Bail decision” in this jurisdiction.";
    uploadTemplate.mockRejectedValueOnce(refusal(text, 400));
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));

    await waitFor(() =>
      expect(nameInput().getAttribute("aria-invalid")).toBe("true")
    );
    expect(screen.getAllByText(text).length).toBeGreaterThanOrEqual(1);
    expect(
      document.getElementById(
        (nameInput().getAttribute("aria-describedby") ?? "").split(" ")[0]
      )?.textContent
    ).toContain(text);
    expect(push).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.clear(nameInput());
    await user.type(nameInput(), "Bail decision 2");
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    expect(uploadTemplate).toHaveBeenCalledTimes(2);
    expect(uploadTemplate.mock.calls[1][3].name).toBe("Bail decision 2");
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("treats a 409 duplicate the same way", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockRejectedValueOnce(
      refusal(
        "There is already a template called “Bail decision” in this jurisdiction.",
        409
      )
    );
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    await waitFor(() =>
      expect(nameInput().getAttribute("aria-invalid")).toBe("true")
    );
  });

  it("says when BenchNotes could not be reached while creating, and keeps the form", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "BenchNotes could not be reached. Check your connection and try again."
    );
    expect(push).not.toHaveBeenCalled();
    expect((nameInput() as HTMLInputElement).value).toBe("Bail decision");
    // Try again works.
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("falls back to the automatic name and renames when the WAF blocks the name", async () => {
    const user = userEvent.setup();
    uploadTemplate
      .mockRejectedValueOnce(refusal("HTTP error! status: 403", 403))
      .mockResolvedValueOnce(
        created({ id: "w1", name: "Iac bail decision v1" })
      );
    saveTemplate.mockResolvedValue(
      created({ id: "w1", name: "Bail decision" })
    );
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/templates/w1/fields")
    );
    expect(uploadTemplate).toHaveBeenCalledTimes(2);
    expect(uploadTemplate.mock.calls[1][3]).toBeUndefined();
    expect(saveTemplate).toHaveBeenCalledWith(
      "IAC",
      "w1",
      expect.objectContaining({
        name: "Bail decision",
        service: null,
        version: "v1",
      })
    );
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("goes on with the automatic name, and says so, when the rename is refused too", async () => {
    const user = userEvent.setup();
    uploadTemplate
      .mockRejectedValueOnce(refusal("HTTP error! status: 403", 403))
      .mockResolvedValueOnce(
        created({ id: "w2", name: "Iac bail decision v1" })
      );
    saveTemplate.mockRejectedValue(refusal("HTTP error! status: 403", 403));
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/templates/w2/fields")
    );
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringContaining("Iac bail decision v1")
    );
  });

  it("does not treat the API's own 403 as the WAF", async () => {
    const user = userEvent.setup();
    uploadTemplate.mockRejectedValue(
      refusal("You do not have permission to manage templates.", 403)
    );
    renderPage();
    await chooseFile();
    await user.click(screen.getByRole("button", { name: "Set up the fields" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "You do not have permission to manage templates."
    );
    expect(uploadTemplate).toHaveBeenCalledTimes(1);
  });
});

describe("an older API, with no inspect route", () => {
  it.each([
    404, 405,
  ])("uploads as soon as the file is chosen when inspect answers %i", async (status) => {
    inspectTemplateFile.mockRejectedValue(
      refusal(status === 404 ? "Not Found" : "Method POST not allowed", status)
    );
    uploadTemplate.mockResolvedValue(created({ id: "old1" }));
    renderPage();
    await chooseFile();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/templates/old1/fields")
    );
    expect(uploadTemplate).toHaveBeenCalledTimes(1);
    const [code, file, replace, named] = uploadTemplate.mock.calls[0];
    expect([code, file.name, replace, named]).toEqual([
      "IAC",
      "iac-bail-decision-v1.docx",
      undefined,
      undefined,
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      "Uploaded as a draft. Check its fields, then make it available to judges."
    );
  });

  it("shows a refusal of that upload as the summary", async () => {
    inspectTemplateFile.mockRejectedValue(refusal("Not Found", 404));
    uploadTemplate.mockRejectedValue(
      refusal("Upload a Word document (.docx).", 400)
    );
    renderPage();
    await chooseFile(docx("notes.txt"));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Upload a Word document (.docx)."
    );
    expect(push).not.toHaveBeenCalled();
  });
});
