import {
  cleanup,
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
import PreviewPage from "@/app/admin/templates/[templateId]/preview/page";
import PublishPage from "@/app/admin/templates/[templateId]/publish/page";
import TemplatesLayout from "@/app/admin/templates/layout";
import TemplatesIndexPage from "@/app/admin/templates/page";
import { goBackText } from "@/components/admin/templates/history-drawer";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  discardConfirm,
  discardedToast,
  discardLabel,
  discardText,
  discardTitle,
  goBackVersionText,
  inProgressText,
  inProgressTitle,
  judgesKeep,
  listVersionLine,
  liveLine,
  previewHeading,
  publishLegend,
  publishSub,
  stageWords,
  versionPublishedToast,
  versionPublishTitle,
  versionSaveBarText,
  versionSavedToast,
  versionStageChoices,
  versionStateOf,
} from "@/lib/template-versioning";
import {
  type AdminTemplate,
  type AvailableTemplate,
  TemplateRefusedError,
  type TemplateSave,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-563 templates-25 (S-6.11, D32 provisional, D42): versions in the editor. The notice in
// the frame, Save on a Live template, the Publish step for a version, Discard, the list line,
// the Preview heading and the versioned Go back. Every number is the API's latest answer's.

Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
if (!globalThis.CSS?.escape) {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
}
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

let versioning = true;
let pathname = "/admin/templates/dr/publish";
const fetchTemplates = vi.fn();
const saveTemplate = vi.fn();
const discardRevision = vi.fn();
const fetchTemplateForm = vi.fn();
const previewBlocks = vi.fn();
const push = vi.fn();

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
vi.mock("@/hooks/use-content-lists", () => ({
  useContentLists: () => ({ lists: [], ready: true }),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => pathname,
  useParams: () => ({ templateId: "dr" }),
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
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchTemplates: (...args: unknown[]) => fetchTemplates(...args),
  saveTemplate: (...args: unknown[]) => saveTemplate(...args),
  discardRevision: (...args: unknown[]) => discardRevision(...args),
  fetchTemplateForm: (...args: unknown[]) => fetchTemplateForm(...args),
  previewBlocks: (...args: unknown[]) => previewBlocks(...args),
}));

const FIELDS = [
  {
    tag: "Reference",
    label: "Reference",
    type: "text",
    required: true,
    options: [],
  },
] as AdminTemplate["fields"];

const SIGNED = { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" };

/** A Live template (version 4) with nothing in progress. */
const live = (extra: Partial<AdminTemplate> = {}): AdminTemplate => ({
  id: "dr",
  name: "Decision and reasons",
  service: "Protection appeals",
  file_name: "dr.docx",
  stage: "live",
  sign_off: SIGNED,
  boxes: [],
  fields: FIELDS,
  problems: [],
  version: "v4",
  version_number: 4,
  shared_as_base: false,
  live_version: null,
  revision_stage: null,
  ...extra,
});

/** The same with version 6 in progress (a stage move was version 5 and 6 numbered), judges on 4. */
const working = (extra: Partial<AdminTemplate> = {}): AdminTemplate =>
  live({
    version: "v9",
    version_number: 6,
    live_version: 4,
    revision_stage: "draft",
    ...extra,
  });

const FORM: AvailableTemplate = {
  id: "dr",
  name: "Decision and reasons",
  service: null,
  fields: [],
};

function renderPage(page: React.ReactNode) {
  return render(
    <TemplatesLayout>
      <TemplateLayout>{page}</TemplateLayout>
    </TemplatesLayout>
  );
}

/** A step body that edits the working copy as the Fields step would. */
function Edit() {
  const t = useTemplates();
  return (
    <button
      type="button"
      onClick={() =>
        t.setWorking((d) => ({
          ...d,
          fields: d.fields.map((f) => ({ ...f, label: "Case number" })),
        }))
      }
    >
      Relabel a field
    </button>
  );
}

const h1 = () => screen.getByRole("heading", { level: 1 });

beforeEach(() => {
  versioning = true;
  pathname = "/admin/templates/dr/publish";
  fetchTemplates.mockReset();
  saveTemplate.mockReset();
  discardRevision.mockReset();
  fetchTemplateForm.mockReset().mockResolvedValue(FORM);
  previewBlocks
    .mockReset()
    .mockResolvedValue({ blocks: [], dictated_tags: [] });
  push.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  document.title = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the state and the words of versions", () => {
  it("shows nothing with the flag off, for a Draft or Test template, or an API with no version number", () => {
    expect(versionStateOf(working(), false)).toBeNull();
    expect(versionStateOf(live({ stage: "draft" }), true)).toBeNull();
    expect(versionStateOf(live({ stage: "test" }), true)).toBeNull();
    expect(
      versionStateOf(live({ version_number: undefined }), true)
    ).toBeNull();
  });

  it("reads every number from the API's answer: n is version_number, m is live_version", () => {
    expect(versionStateOf(live(), true)).toEqual({ kind: "live", n: 4 });
    expect(versionStateOf(working(), true)).toEqual({
      kind: "in-progress",
      n: 6,
      m: 4,
      stage: "draft",
    });
    expect(
      versionStateOf(
        working({ revision_stage: "test", version_number: 9 }),
        true
      )
    ).toEqual({ kind: "in-progress", n: 9, m: 4, stage: "test" });
    expect(judgesKeep(versionStateOf(working(), true))).toBe(4);
    expect(judgesKeep(versionStateOf(live(), true))).toBe(4);
    expect(judgesKeep(null)).toBeNull();
  });

  it("says where the version is, in the notice, the line and the list", () => {
    const draft = { kind: "in-progress", n: 6, m: 4, stage: "draft" } as const;
    const test = { ...draft, stage: "test" } as const;
    expect(stageWords("draft")).toBe("a draft");
    expect(stageWords("test")).toBe("with your test group");
    expect(inProgressTitle(draft)).toBe(
      "You’re working on version 6, a draft."
    );
    expect(inProgressTitle(test)).toBe(
      "You’re working on version 6, with your test group."
    );
    expect(inProgressText(draft)).toBe(
      "Judges keep using version 4 until this one is tested and signed off on the Publish step. Then it applies from each judge’s next new hearing; hearings already started keep the version they started with."
    );
    expect(liveLine({ kind: "live", n: 4 })).toBe(
      "This template is live. Saving a change makes version 5 as a draft. Judges keep using version 4 until it’s tested and signed off."
    );
    expect(discardLabel(6)).toBe("Discard version 6…");
    expect(listVersionLine(draft)).toBe("Version 6 in Draft");
    expect(listVersionLine(test)).toBe("Version 6 in Test");
    expect(previewHeading(6)).toBe("Preview of version 6");
  });

  it("has the save bar sentence and the toasts after a save", () => {
    expect(versionSaveBarText(4)).toBe(
      "Unsaved changes. Judges keep version 4 until you test and publish this one."
    );
    // The first save: nothing was in progress, now version 5 is.
    expect(versionSavedToast(live(), working({ version_number: 5 }))).toBe(
      "Saved as version 5, a draft. Judges keep version 4 until you test this one and it’s signed off."
    );
    // Another save: still in progress, the number is the API's.
    expect(versionSavedToast(working(), working({ version_number: 7 }))).toBe(
      "Saved. Version 7 is still a draft; judges keep version 4."
    );
    expect(
      versionSavedToast(
        working(),
        working({ version_number: 7, revision_stage: "test" })
      )
    ).toBe(
      "Saved. Version 7 is still with your test group; judges keep version 4."
    );
    // A save that touched no version says nothing of one.
    expect(versionSavedToast(live(), live())).toBeNull();
  });

  it("has the Publish copy for a version, from the API's numbers", () => {
    expect(publishLegend(6)).toBe("Version 6: who gets it?");
    expect(publishSub(6, 4)).toBe(
      "Version 4 stays live for every judge until version 6 goes live."
    );
    expect(versionStageChoices(6, 4).map((c) => c.text)).toEqual([
      "Only administrators see version 6, in Preview.",
      "Your test group gets version 6 on their new hearings. Everyone else keeps version 4.",
      "Every judge gets version 6 on their next new hearing. Hearings already started keep the version they started with.",
    ]);
    expect(versionPublishTitle("Decision", 6)).toBe(
      "Decision – Publish version 6"
    );
    const before = { kind: "in-progress", n: 6, m: 4, stage: "draft" } as const;
    // After publishing the live version is the number the publish made, not one counted here.
    expect(
      versionPublishedToast("live", before, live({ version_number: 8 }))
    ).toBe(
      "Version 8 is live. Judges get it on their next new hearing; hearings already started keep version 4 or earlier."
    );
    expect(
      versionPublishedToast("test", before, working({ version_number: 7 }))
    ).toBe("Your test group now gets version 7 on new hearings.");
    expect(
      versionPublishedToast("draft", before, working({ version_number: 7 }))
    ).toBe("Version 7 is a draft. Judges keep version 4.");
  });

  it("has the Discard copy", () => {
    expect(discardTitle(6)).toBe("Discard version 6?");
    expect(discardText(4)).toBe(
      "Everything changed since version 4 is lost. Judges carry on with version 4, as now."
    );
    expect(discardConfirm(6)).toBe("Discard version 6");
    expect(discardedToast(6, 4)).toBe(
      "Version 6 discarded. Judges carry on with version 4."
    );
  });

  it("says Go back makes a draft version under versioning, and what it replaces", () => {
    expect(goBackVersionText({ kind: "live", n: 4 }, 2)).toBe(
      "This makes a new version with version 2’s settings, as a draft. Judges keep version 4 until it is tested and signed off."
    );
    expect(
      goBackVersionText({ kind: "in-progress", n: 6, m: 4, stage: "test" }, 2)
    ).toBe(
      "This replaces version 6 with a new version made from version 2’s settings, as a draft. Judges keep version 4 until it is tested and signed off."
    );
    expect(goBackText(live(), true, 2)).toContain("as a draft");
    expect(goBackText(working(), true, 2)).toContain("replaces version 6");
    // A Draft template has no version rule: what it always said.
    expect(goBackText(live({ stage: "draft" }), true, 2)).toBe(
      "This makes a new version with version 2’s settings. Who can see this template stays as it is now."
    );
    // Flag off: the live behaviour, unchanged.
    expect(goBackText(live(), false, 2)).toBe(
      "This makes a new version with version 2’s settings. Judges get it at once."
    );
  });
});

describe("the notice in the frame", () => {
  async function open(t: AdminTemplate, page: React.ReactNode = <p>step</p>) {
    fetchTemplates.mockResolvedValue([t]);
    renderPage(page);
    await screen.findByRole("heading", { level: 1 });
  }

  it("tells the administrator which version they are working on, in a status", async () => {
    await open(working());
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain(
      "You’re working on version 6, a draft."
    );
    expect(notice.textContent).toContain(
      "Judges keep using version 4 until this one is tested and signed off on the Publish step."
    );
    expect(
      within(notice).getByRole("button", { name: "Discard version 6…" })
    ).toBeTruthy();
  });

  it("says with your test group when the version is in Test", async () => {
    await open(working({ revision_stage: "test" }));
    expect(screen.getByRole("status").textContent).toContain(
      "You’re working on version 6, with your test group."
    );
  });

  it("is a quiet line, not a status, for a Live template with no version in progress", async () => {
    await open(live());
    expect(screen.queryByRole("status")).toBeNull();
    expect(
      screen.getByText(
        "This template is live. Saving a change makes version 5 as a draft. Judges keep using version 4 until it’s tested and signed off."
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Discard version/ })
    ).toBeNull();
  });

  it("is not there for a Draft template", async () => {
    await open(live({ stage: "draft", sign_off: null }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/This template is live/)).toBeNull();
  });

  it("is not there with the flag off, even with a version in progress", async () => {
    versioning = false;
    await open(working());
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/You’re working on version/)).toBeNull();
    expect(screen.queryByText(/This template is live/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Discard version/ })
    ).toBeNull();
  });

  it("changes its numbers when the API's answer does, never counting them itself", async () => {
    fetchTemplates.mockResolvedValue([working()]);
    saveTemplate.mockResolvedValue(
      working({ version: "v10", version_number: 12, revision_stage: "test" })
    );
    const user = userEvent.setup();
    renderPage(<PublishPage />);
    await user.click(await screen.findByRole("radio", { name: "Test" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "You’re working on version 12, with your test group."
      )
    );
  });
});

describe("Discard version", () => {
  async function openDialog(t: AdminTemplate = working()) {
    fetchTemplates.mockResolvedValue([t]);
    const user = userEvent.setup();
    renderPage(<p>step</p>);
    await user.click(
      await screen.findByRole("button", { name: "Discard version 6…" })
    );
    return { user, dialog: await screen.findByRole("alertdialog") };
  }

  it("asks by name, says what is lost and that judges carry on, and puts focus on Keep it", async () => {
    const { dialog } = await openDialog();
    expect(
      within(dialog).getByRole("heading", { name: "Discard version 6?" })
    ).toBeTruthy();
    expect(dialog.textContent).toContain(
      "Everything changed since version 4 is lost. Judges carry on with version 4, as now."
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep it" })
    );
    expect(
      within(dialog).getByRole("button", { name: "Discard version 6" })
    ).toBeTruthy();
  });

  it("leaves everything alone on Keep it and on Escape", async () => {
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await user.click(
      screen.getByRole("button", { name: "Discard version 6…" })
    );
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(discardRevision).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("calls the API with the version it was made from, shows the live content and moves focus to the heading", async () => {
    // The live content is back as the working copy; judges' version 4 is untouched; the discard
    // was itself a numbered version (7) and nothing is in progress.
    discardRevision.mockResolvedValue(
      live({ version: "v10", version_number: 7, name: "Decision and reasons" })
    );
    const { user, dialog } = await openDialog();
    await user.click(
      within(dialog).getByRole("button", { name: "Discard version 6" })
    );
    await waitFor(() =>
      expect(discardRevision).toHaveBeenCalledWith("IAC", "dr", "v9")
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Version 6 discarded. Judges carry on with version 4."
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText(/You’re working on version/)).toBeNull();
    // The quiet line of a Live template is back, from the API's numbers.
    expect(
      screen.getByText(/Saving a change makes version 8 as a draft/)
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(h1()));
  });

  it("shows the API's refusal in the dialog and keeps it open", async () => {
    discardRevision.mockRejectedValue(
      new TemplateRefusedError(
        "The template was changed meanwhile. Reload it and make your change again.",
        [],
        409
      )
    );
    const { user, dialog } = await openDialog();
    await user.click(
      within(dialog).getByRole("button", { name: "Discard version 6" })
    );
    expect(
      await within(dialog).findByText(
        "The template was changed meanwhile. Reload it and make your change again."
      )
    ).toBeTruthy();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the Publish step for a version", () => {
  async function open(t: AdminTemplate = working()) {
    fetchTemplates.mockResolvedValue([t]);
    saveTemplate.mockImplementation(
      async (_code: string, _id: string, body: TemplateSave) =>
        body.revision_stage === "live"
          ? live({ version: "v10", version_number: 8, sign_off: SIGNED })
          : working({
              version: "v10",
              version_number: 7,
              revision_stage: body.revision_stage as "draft" | "test",
            })
    );
    const user = userEvent.setup();
    renderPage(<PublishPage />);
    const save = await screen.findByRole("button", { name: "Save" });
    return { user, save };
  }
  const radio = (name: string) => screen.getByRole("radio", { name });
  const sent = (): TemplateSave => saveTemplate.mock.calls[0][2];

  it("asks who gets version n, with the cards' words and the live version's number", async () => {
    await open();
    expect(
      screen.getByRole("heading", { level: 2, name: "Version 6: who gets it?" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Version 4 stays live for every judge until version 6 goes live."
      )
    ).toBeTruthy();
    expect(radio("Draft").getAttribute("aria-describedby")).toBeTruthy();
    expect(
      screen.getByText("Only administrators see version 6, in Preview.")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Your test group gets version 6 on their new hearings. Everyone else keeps version 4."
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Every judge gets version 6 on their next new hearing. Hearings already started keep the version they started with."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Who can choose it?")).toBeNull();
    // The version's own stage is the one chosen.
    expect((radio("Draft") as HTMLInputElement).checked).toBe(true);
  });

  it("has Discard at the left of the footer and Save at the right, in that tab order", async () => {
    const { user, save } = await open();
    const footerDiscard = screen
      .getAllByRole("button", { name: "Discard version 6…" })
      .find((b) => b.closest("form"));
    expect(footerDiscard).toBeTruthy();
    expect(
      (footerDiscard as HTMLElement).compareDocumentPosition(save) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    footerDiscard?.focus();
    await user.tab();
    expect(document.activeElement).toBe(save);
    expect(document.title).toContain(
      "Decision and reasons – Publish version 6"
    );
  });

  it("opens the same Discard question from the footer", async () => {
    const { user } = await open();
    const footerDiscard = screen
      .getAllByRole("button", { name: "Discard version 6…" })
      .find((b) => b.closest("form")) as HTMLElement;
    await user.click(footerDiscard);
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Discard version 6?" })
    ).toBeTruthy();
  });

  it("moves the version to Test without touching the template's own stage, and toasts with the API's number", async () => {
    const { user, save } = await open();
    await user.click(radio("Test"));
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    // The template's own stage stays Live; the version moves by revision_stage.
    expect(sent().stage).toBe("live");
    expect(sent().revision_stage).toBe("test");
    expect(sent().sign_off).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith(
      "Your test group now gets version 7 on new hearings."
    );
    await waitFor(() => expect(document.activeElement).toBe(h1()));
  });

  it("keeps the version a draft and says judges keep the live one", async () => {
    const { user, save } = await open(working({ revision_stage: "test" }));
    await user.click(radio("Draft"));
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(sent().revision_stage).toBe("draft");
    expect(toast.success).toHaveBeenCalledWith(
      "Version 7 is a draft. Judges keep version 4."
    );
  });

  it("asks for the sign-off when Live is chosen, and does not save without it", async () => {
    const { user, save } = await open();
    expect(screen.queryByText("Sign-off")).toBeNull();
    await user.click(radio("Live"));
    expect(
      screen.getByText(
        "A new version can only go live once the service lead has signed it off."
      )
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        "I confirm the service lead has signed off version 6"
      )
    ).toBeTruthy();
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    expect(
      screen.getAllByText(
        "Enter the name of the service lead who signed it off"
      ).length
    ).toBeGreaterThan(0);
  });

  it("publishes with the sign-off, says the live version is the one the publish made, and takes focus to the heading", async () => {
    const { user, save } = await open();
    await user.click(radio("Live"));
    await user.type(
      screen.getByLabelText("Service lead who signed it off"),
      "A Lead"
    );
    await user.click(
      screen.getByLabelText(
        "I confirm the service lead has signed off version 6"
      )
    );
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(sent().stage).toBe("live");
    expect(sent().revision_stage).toBe("live");
    expect(sent().sign_off).toEqual({
      service_lead: "A Lead",
      confirmed: true,
    });
    expect(toast.success).toHaveBeenCalledWith(
      "Version 8 is live. Judges get it on their next new hearing; hearings already started keep version 4 or earlier."
    );
    // Nothing is in progress any more: the ordinary Publish step and no notice.
    await waitFor(() =>
      expect(screen.queryByText(/You’re working on version/)).toBeNull()
    );
    expect(screen.getByText("Who can choose it?")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(h1()));
  });

  it("blocks Test and Live while the version has problems, but lets Draft be saved", async () => {
    const { user, save } = await open(
      working({ problems: ["Box “Hearing” needs a question"] })
    );
    await user.click(radio("Test"));
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "step before version 6 can be tested or go live:"
    );
    expect(alert.textContent).toContain("Box “Hearing” needs a question");
    await user.click(radio("Live"));
    await user.click(save);
    expect(saveTemplate).not.toHaveBeenCalled();
    await user.click(radio("Draft"));
    await user.click(save);
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(sent().revision_stage).toBe("draft");
  });

  it("sends the unsaved edits from the Fields step with it, as the ordinary step does", async () => {
    fetchTemplates.mockResolvedValue([working()]);
    saveTemplate.mockResolvedValue(
      working({ version: "v10", version_number: 7 })
    );
    const user = userEvent.setup();
    renderPage(
      <>
        <PublishPage />
        <Edit />
      </>
    );
    await user.click(
      await screen.findByRole("button", { name: "Relabel a field" })
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(sent().fields[0].label).toBe("Case number");
  });

  it("is the ordinary step with the flag off, with a version in progress or not", async () => {
    versioning = false;
    await open();
    expect(screen.getByText("Who can choose it?")).toBeTruthy();
    expect(screen.queryByText(/Version 6: who gets it/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Discard version/ })
    ).toBeNull();
  });

  it("says a save of a Live template that started a version made one, not that judges can choose it", async () => {
    fetchTemplates.mockResolvedValue([live()]);
    saveTemplate.mockResolvedValue(
      working({ version: "v5", version_number: 5 })
    );
    const user = userEvent.setup();
    renderPage(
      <>
        <PublishPage />
        <Edit />
      </>
    );
    await user.click(
      await screen.findByRole("button", { name: "Relabel a field" })
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(
      "Saved as version 5, a draft. Judges keep version 4 until you test this one and it’s signed off."
    );
  });
});

describe("Save on the Fields step", () => {
  async function open(t: AdminTemplate) {
    pathname = "/admin/templates/dr/fields";
    fetchTemplates.mockResolvedValue([t]);
    const user = userEvent.setup();
    renderPage(
      <>
        <FieldsPage />
        <Edit />
      </>
    );
    await user.click(
      await screen.findByRole("button", { name: "Relabel a field" })
    );
    return user;
  }

  it("says judges keep the live version in the Save bar of a Live template", async () => {
    await open(live());
    const bar = await waitFor(() => {
      const found = document.querySelector('[data-slot="save-bar"]');
      if (!found) throw new Error("no bar");
      return found as HTMLElement;
    });
    expect(bar.textContent).toContain(
      "Unsaved changes. Judges keep version 4 until you test and publish this one."
    );
  });

  it("uses the version judges keep, not the one in progress, while a version is in progress", async () => {
    await open(working());
    const bar = document.querySelector('[data-slot="save-bar"]') as HTMLElement;
    expect(bar.textContent).toContain("Judges keep version 4 until you test");
    expect(bar.textContent).not.toContain("version 6");
  });

  it("toasts that the first save made a draft version, from the API's numbers", async () => {
    const user = await open(live());
    saveTemplate.mockResolvedValue(
      working({ version: "v5", version_number: 5 })
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    // The Fields step keeps the template's own stage and sends no move.
    expect(saveTemplate.mock.calls[0][2].stage).toBe("live");
    expect(saveTemplate.mock.calls[0][2].revision_stage).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith(
      "Saved as version 5, a draft. Judges keep version 4 until you test this one and it’s signed off."
    );
  });

  it("toasts that the version is still where it was on a later save", async () => {
    const user = await open(working({ revision_stage: "test" }));
    saveTemplate.mockResolvedValue(
      working({ version: "v10", version_number: 7, revision_stage: "test" })
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saveTemplate).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(
      "Saved. Version 7 is still with your test group; judges keep version 4."
    );
  });

  it("is as before with the flag off", async () => {
    versioning = false;
    const user = await open(live());
    const bar = document.querySelector('[data-slot="save-bar"]') as HTMLElement;
    expect(bar.textContent).toContain(
      "Unsaved changes. Judges see them once you save"
    );
    saveTemplate.mockResolvedValue(live({ version: "v5" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved Decision and reasons")
    );
  });
});

describe("the list line", () => {
  async function openList(templates: AdminTemplate[]) {
    pathname = "/admin/templates";
    fetchTemplates.mockResolvedValue(templates);
    render(
      <TemplatesLayout>
        <TemplatesIndexPage />
      </TemplatesLayout>
    );
    await screen.findByRole("table");
  }

  it("puts the version in progress under the live stage", async () => {
    await openList([
      working(),
      working({
        id: "b",
        name: "Other",
        revision_stage: "test",
        version_number: 9,
      }),
      live({ id: "c", name: "Plain live" }),
    ]);
    const rows = screen.getAllByRole("row");
    const rowOf = (name: string) =>
      rows.find((row) =>
        within(row).queryByRole("link", { name })
      ) as HTMLElement;
    const first = rowOf("Decision and reasons");
    expect(within(first).getByText("Live")).toBeTruthy();
    expect(within(first).getByText("Version 6 in Draft")).toBeTruthy();
    expect(within(rowOf("Other")).getByText("Version 9 in Test")).toBeTruthy();
    expect(
      within(rowOf("Plain live")).queryByText(/in Draft|in Test/)
    ).toBeNull();
  });

  it("is not there with the flag off", async () => {
    versioning = false;
    await openList([working()]);
    expect(screen.queryByText(/Version 6 in/)).toBeNull();
  });
});

describe("the Preview heading", () => {
  async function openPreview(t: AdminTemplate) {
    pathname = "/admin/templates/dr/preview";
    fetchTemplates.mockResolvedValue([t]);
    renderPage(<PreviewPage />);
    await screen.findByText(/Fill in the form as a judge would/);
  }

  it("says which version is previewed", async () => {
    await openPreview(working());
    expect(
      screen.getByRole("heading", { level: 2, name: "Preview of version 6" })
    ).toBeTruthy();
    await waitFor(() => expect(fetchTemplateForm).toHaveBeenCalled());
  });

  it("is not there with the flag off", async () => {
    versioning = false;
    await openPreview(working());
    expect(screen.queryByText(/Preview of version/)).toBeNull();
    await waitFor(() => expect(fetchTemplateForm).toHaveBeenCalled());
  });
});
