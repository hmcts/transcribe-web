import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import {
  useWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { useWorkspaceTitle } from "@/components/workspace/use-workspace-title";
import {
  type AvailableTemplate,
  TemplateRefusedError,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-547, workspace-16: the Details tab of the live dictation (S-4.1): the template's
// questions with "(optional)" in words, the error summary after a Submit that stopped on a
// missing answer, the answers rail, and the choice of no template. The dictation itself is the
// one above the tabs (SD-22): nothing new is saved here.

const h = vi.hoisted(() => ({
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
  fetchRevision: vi.fn(),
  speech: { current: null as any },
  push: vi.fn(),
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => true,
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: (props: any) => {
    h.speech.current = props;
    return <div>Transcript area</div>;
  },
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: h.fetchTemplates,
  fetchTemplateRevision: h.fetchRevision,
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/live-draft-telemetry", () => ({
  liveDraftTelemetry: {
    saveFailed: vi.fn(),
    autosaveStalled: vi.fn(),
    saveRecovered: vi.fn(),
    restoreSucceeded: vi.fn(),
    restoreFailed: vi.fn(),
  },
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));

// Radix Select and Checkbox use DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
class ResizeObserverStub {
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

const JUDGMENT: AvailableTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Judgment",
  service: null,
  revision: "r1",
  sections: [
    { tag: "Background", label: "Background" },
    { tag: "Findings", label: "Findings" },
  ],
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Party1Title",
      label: "First party is the",
      type: "dropdown",
      required: true,
      options: [
        { value: "Claimant", label: "Claimant" },
        { value: "Respondent", label: "Respondent" },
      ],
    },
    {
      tag: "Party2Rep",
      label: "Second party's representative",
      type: "text",
      required: false,
      options: [],
    },
    {
      tag: "Hidden",
      label: "Secret title",
      type: "text",
      required: false,
      options: [],
      hide_label: true,
    },
  ],
};
const REASONS: AvailableTemplate = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Reasons",
  service: null,
  fields: [
    {
      tag: "Agreed",
      label: "Agreed by the parties",
      type: "yes_no",
      required: true,
      options: [],
    },
  ],
};
/** Only text questions, so a keyboard alone can answer them. */
const TEXT_ONLY: AvailableTemplate = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Short form",
  service: null,
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Venue",
      label: "Venue",
      type: "text",
      required: true,
      options: [],
    },
  ],
};

let shell: ReturnType<typeof useWorkspaceExtras> = {};
function ShellProbe() {
  shell = useWorkspaceExtras();
  return null;
}
/** The header's one primary action, as `WorkspaceHeader` draws it from the extras (AC-X16). */
function HeaderPrimary() {
  const { primaryAction } = useWorkspaceExtras();
  if (!primaryAction) return null;
  return (
    <button
      type="button"
      aria-disabled={primaryAction.busy || undefined}
      onClick={() => {
        if (!primaryAction.busy) primaryAction.onClick();
      }}
    >
      {primaryAction.busy ? primaryAction.busyLabel : primaryAction.label}
    </button>
  );
}
function TitleProbe() {
  useWorkspaceTitle(["Hearing", "Details"]);
  return null;
}

type Tab = "notes" | "details";
function Workspace({ tab }: { tab: Tab }) {
  return (
    <WorkspaceExtrasProvider>
      <ShellProbe />
      <TitleProbe />
      <HeaderPrimary />
      <ToastHost />
      <DictationWorkspace layout="workspace" tab={tab} />
    </WorkspaceExtrasProvider>
  );
}

async function renderDetails(
  templates: AvailableTemplate[] = [JUDGMENT],
  tab: Tab = "details"
) {
  h.fetchTemplates.mockResolvedValue(templates);
  const view = render(<Workspace tab={tab} />);
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
  return view;
}

// The toast host has `alert` regions of its own: the summary is found by what it is.
const querySummary = () =>
  document.querySelector<HTMLElement>("[data-slot=error-summary]");
const findSummary = async () => {
  await waitFor(() => expect(querySummary()).not.toBeNull());
  return querySummary() as HTMLElement;
};

const detailsSection = () =>
  document.querySelector("[data-slot=workspace-details]") as HTMLElement;

beforeEach(() => {
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset();
  h.fetchRevision.mockReset();
  h.push.mockClear();
  h.speech.current = null;
  shell = {};
  document.title = "Before";
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Details: the questions", () => {
  it("names every control, says (optional) in words, has no asterisk, and keeps aria-required", async () => {
    await renderDetails();
    const caseNumber = await screen.findByLabelText("Case number");
    expect(caseNumber.getAttribute("aria-required")).toBe("true");
    expect(
      detailsSection().querySelector('[aria-hidden="true"]')?.textContent
    ).not.toBe("*");
    expect(detailsSection().textContent).not.toContain("*");
    // A required question is not marked; an optional one says so, in the label.
    expect(screen.queryByLabelText(/Case number.*required/)).toBeNull();
    const optional = screen.getByLabelText(
      "Second party's representative (optional)"
    );
    expect(optional.getAttribute("aria-required")).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "First party is the" })
    ).toBeTruthy();
  });

  it("keeps a hidden title out of sight but not out of the accessible name (DIAAT-438)", async () => {
    await renderDetails();
    const box = await screen.findByLabelText("Secret title (optional)");
    const label = detailsSection().querySelector(`label[for="${box.id}"]`);
    expect(label?.className).toContain("sr-only");
  });

  it("shows the Template chooser with its hint and what the template asks and dictates", async () => {
    await renderDetails([JUDGMENT, REASONS]);
    const chooser = await screen.findByRole("combobox", { name: "Template" });
    expect(chooser.getAttribute("aria-describedby")).toBe(
      "template-choice-hint"
    );
    expect(
      screen.getByText(
        "Decides which questions you're asked and what the decision looks like."
      )
    ).toBeTruthy();
    expect(screen.getByText("4 questions, 2 dictated sections")).toBeTruthy();
  });

  it("shows a single template's name as text, not a chooser (as the live form does)", async () => {
    await renderDetails([JUDGMENT]);
    await screen.findByLabelText("Case number");
    expect(screen.queryByRole("combobox", { name: "Template" })).toBeNull();
    expect(
      detailsSection().querySelector("p#template-choice")?.textContent
    ).toBe("Judgment");
  });

  it("lists the dictated sections with a link to Notes, and nothing the API does not tell", async () => {
    await renderDetails();
    await screen.findByLabelText("Case number");
    const filled = screen.getByRole("heading", { name: "Filled in for you" });
    const list = filled.parentElement as HTMLElement;
    expect(within(list).getByText("Background")).toBeTruthy();
    expect(
      within(list)
        .getAllByRole("link", { name: "Notes" })[0]
        .getAttribute("href")
    ).toMatch(/^\/hearing\/current\/notes\/./);
    // The prototype's value sources are not built (no recording on a dictation).
    expect(detailsSection().textContent).not.toMatch(/Read from the recording/);
    expect(detailsSection().textContent).not.toMatch(/Mentioned at/);
  });

  it("says there are no hearing details when no template is offered", async () => {
    await renderDetails([]);
    expect(
      await screen.findByText(
        "There are no hearing details to fill in for this dictation."
      )
    ).toBeTruthy();
  });
});

/** Questions in the administrator's order, the groups interleaved: Parties, Decision, Parties. */
const GROUPED: AvailableTemplate = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Grouped judgment",
  service: null,
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
      group: "Case",
    },
    {
      tag: "Outcome",
      label: "Outcome",
      type: "text",
      required: true,
      options: [],
      group: "Decision",
    },
    {
      tag: "Claimant",
      label: "Claimant",
      type: "text",
      required: true,
      options: [],
      group: "Case",
    },
    {
      tag: "Notes",
      label: "Reasons in brief",
      type: "long_text",
      required: false,
      options: [],
      group: "Decision",
    },
    {
      tag: "Venue",
      label: "Venue",
      type: "text",
      required: true,
      options: [],
    },
  ],
};

describe("Details: groups (D31, S-4.5)", () => {
  it("puts the questions under the administrator's group headings, in order of first appearance", async () => {
    await renderDetails([GROUPED]);
    await screen.findByLabelText("Case number");
    const groups = within(detailsSection())
      .getAllByRole("group")
      .map((g) => g.querySelector("legend")?.textContent);
    // "Venue" has no group: it is in the default group, which comes where it first appears.
    expect(groups).toEqual(["Case", "Decision", "Questions"]);
    const headings = within(detailsSection())
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["Case", "Decision", "Questions"]);
    const caseGroup = within(detailsSection()).getByRole("group", {
      name: "Case",
    });
    expect(within(caseGroup).getByLabelText("Case number")).toBeTruthy();
    expect(within(caseGroup).getByLabelText("Claimant")).toBeTruthy();
    expect(within(caseGroup).queryByLabelText("Outcome")).toBeNull();
  });

  it("lays the questions out in a grid, one column at 760 px and two above, a long text across", async () => {
    await renderDetails([GROUPED]);
    await screen.findByLabelText("Case number");
    const grids = detailsSection().querySelectorAll("[data-slot=details-grid]");
    expect(grids).toHaveLength(3);
    expect(grids[0].className).toContain("grid-cols-1");
    expect(grids[0].className).toContain("min-[761px]:grid-cols-2");
    const reasons = screen.getByLabelText("Reasons in brief (optional)");
    expect(
      reasons.closest("[data-slot=details-grid] > div")?.className
    ).toContain("col-span-full");
    const claimant = screen.getByLabelText("Claimant");
    expect(
      claimant.closest("[data-slot=details-grid] > div")?.className ?? ""
    ).not.toContain("col-span-full");
  });

  it("lists the missing answers in the order the page shows them, group by group", async () => {
    await renderDetails([GROUPED]);
    const rail = await screen.findByRole("complementary", {
      name: "About your answers",
    });
    expect(
      await within(rail).findByRole("heading", {
        name: "4 questions to answer",
      })
    ).toBeTruthy();
    // `fields` order would be Case number, Outcome, Claimant, Venue.
    expect(
      within(rail)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Case number", "Claimant", "Outcome", "Venue"]);
  });

  it("links each missing answer to its question inside its group", async () => {
    const user = userEvent.setup();
    await renderDetails([GROUPED]);
    const rail = await screen.findByRole("complementary", {
      name: "About your answers",
    });
    await user.click(within(rail).getByRole("link", { name: "Outcome" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Outcome"));
  });

  it("keeps the error summary in the same order after a Submit that stopped", async () => {
    const user = userEvent.setup();
    await renderDetails([GROUPED]);
    await screen.findByLabelText("Case number");
    await user.type(screen.getByLabelText("Claimant"), "A Person");
    await user.click(await screen.findByRole("button", { name: /submit/i }));
    const summary = await findSummary();
    expect(
      within(summary)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Enter case number", "Enter outcome", "Enter venue"]);
  });

  it("draws no group heading for a template with no groups, and the same grid", async () => {
    await renderDetails([JUDGMENT]);
    await screen.findByLabelText("Case number");
    expect(
      within(detailsSection()).queryAllByRole("heading", { level: 3 })
    ).toHaveLength(1); // "Filled in for you" only.
    expect(
      within(detailsSection()).queryByRole("heading", { name: "Questions" })
    ).toBeNull();
    expect(
      detailsSection().querySelectorAll("[data-slot=details-grid]")
    ).toHaveLength(1);
  });
});

describe("Details: the answers rail", () => {
  it("counts what is left, links each question, and updates as answers are given", async () => {
    const user = userEvent.setup();
    await renderDetails();
    const heading = await screen.findByRole("heading", {
      name: "2 questions to answer",
    });
    // Polite, so a screen reader hears the count change and not every keystroke.
    expect(heading.getAttribute("aria-live")).toBe("polite");
    const rail = screen.getByRole("complementary", {
      name: "About your answers",
    });
    expect(
      within(rail).getByRole("link", { name: "Case number" })
    ).toBeTruthy();

    // Each link is at least 24 px high (2.5.8): a text link would be 17 px in a gap-1 list.
    expect(
      within(rail).getByRole("link", { name: "Case number" }).className
    ).toContain("min-h-6");

    // A link moves focus to its question.
    await user.click(within(rail).getByRole("link", { name: "Case number" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Case number"));

    await user.type(screen.getByLabelText("Case number"), "1/2026");
    expect(
      await screen.findByRole("heading", { name: "1 question to answer" })
    ).toBeTruthy();
    await user.click(screen.getByRole("combobox", { name: /First party/ }));
    await user.click(await screen.findByRole("option", { name: "Claimant" }));
    expect(
      await screen.findByRole("heading", { name: "All questions answered" })
    ).toBeTruthy();
    expect(
      within(rail).queryByRole("link", { name: "Case number" })
    ).toBeNull();
  });

  it("says that required questions do not stop dictating, and only the live words about saving", async () => {
    await renderDetails();
    await screen.findByLabelText("Case number");
    const text = detailsSection().textContent ?? "";
    expect(text).toContain("You can start dictating before you finish.");
    expect(text).toContain(
      "Your answers are saved with your draft and can be restored within 24 hours if you leave this page."
    );
    // D39: not shipped as fact.
    expect(text).not.toMatch(/appear in the decision straight away/);
    expect(text).not.toMatch(/Where your answers go/);
  });

  it("lets the judge start dictating with answers missing (S-4.1)", async () => {
    const user = userEvent.setup();
    await renderDetails();
    await screen.findByLabelText("Case number");
    expect(shell.detailsMissing).toBe(2);
    await user.click(screen.getByRole("button", { name: /^Record/ }));
    await waitFor(() => expect(h.speech.current.recordingActive).toBe(true));
    expect(shell.detailsMissing).toBe(2);
  });
});

describe("Details: after a Submit that stopped on a missing answer", () => {
  async function failSubmit(view: Awaited<ReturnType<typeof renderDetails>>) {
    await waitFor(() => expect(shell.primaryAction).toBeDefined());
    await act(async () => shell.primaryAction?.onClick());
    return view;
  }

  it("sends the judge to Details, shows no toast, and shows no summary before then", async () => {
    const error = vi.spyOn(toast, "error");
    const view = await renderDetails([JUDGMENT], "notes");
    await failSubmit(view);
    expect(h.push).toHaveBeenCalledWith("/hearing/current/details");
    expect(error).not.toHaveBeenCalled();
    // On Notes the section is hidden and its summary not drawn.
    expect(detailsSection().hasAttribute("hidden")).toBe(true);
    expect(screen.queryByText("There's a problem")).toBeNull();
  });

  it("shows the error summary with a link to each field, takes focus, and marks each field in text", async () => {
    const view = await renderDetails([JUDGMENT], "notes");
    await failSubmit(view);
    view.rerender(<Workspace tab="details" />);

    const summary = await findSummary();
    expect(summary.getAttribute("role")).toBe("alert");
    expect(within(summary).getByText("There's a problem")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(summary));
    const links = within(summary).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Enter case number",
      "Select first party is the",
    ]);

    // Inline text as well as the summary: not colour alone (AC-X7).
    const caseNumber = screen.getByLabelText("Case number");
    expect(caseNumber.getAttribute("aria-invalid")).toBe("true");
    const message = document.getElementById(
      caseNumber.getAttribute("aria-describedby") ?? ""
    );
    expect(message?.textContent).toBe("Error: Enter case number");

    // The page title says so.
    expect(shell.errorTitle).toBe(true);
    await waitFor(() =>
      expect(document.title).toBe("Error: Hearing – Details – BenchNotes")
    );
  });

  it("moves focus to the field when its link is used, from the keyboard", async () => {
    const user = userEvent.setup();
    const view = await renderDetails([JUDGMENT], "notes");
    await failSubmit(view);
    view.rerender(<Workspace tab="details" />);
    const summary = await findSummary();
    await user.click(
      within(summary).getByRole("link", { name: "Select first party is the" })
    );
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: /First party is the/ })
    );
    // Enter on the first link: the same.
    within(summary).getByRole("link", { name: "Enter case number" }).focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByLabelText("Case number"));
  });

  it("drops a link as its question is answered, and the summary and the title with the last one", async () => {
    const user = userEvent.setup();
    const view = await renderDetails([JUDGMENT], "details");
    await failSubmit(view);
    const summary = await findSummary();
    await user.type(screen.getByLabelText("Case number"), "1/2026");
    await waitFor(() =>
      expect(
        within(summary).queryByRole("link", { name: /case number/ })
      ).toBeNull()
    );
    await user.click(screen.getByRole("combobox", { name: /First party/ }));
    await user.click(await screen.findByRole("option", { name: "Claimant" }));
    await waitFor(() => expect(querySummary()).toBeNull());
    expect(shell.errorTitle).toBe(false);
  });

  it("focuses the summary again on a second failed Submit", async () => {
    const view = await renderDetails([JUDGMENT], "details");
    await failSubmit(view);
    const summary = await findSummary();
    await waitFor(() => expect(document.activeElement).toBe(summary));
    act(() => screen.getByLabelText("Case number").focus());
    expect(document.activeElement).not.toBe(summary);
    await failSubmit(view);
    await waitFor(() => expect(document.activeElement).toBe(summary));
  });

  it("does not disable Submit to stop it being used", async () => {
    await renderDetails([JUDGMENT], "details");
    const submit = await screen.findByRole("button", {
      name: "Submit hearing",
    });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(submit.getAttribute("aria-disabled")).toBeNull();
  });

  it("words a date that is not a date as the live form does, in the summary too", async () => {
    const withDate: AvailableTemplate = {
      ...REASONS,
      fields: [
        {
          tag: "HearingDate",
          label: "Hearing date",
          type: "date",
          required: true,
          options: [],
        },
      ],
    };
    const view = await renderDetails([withDate], "details");
    await failSubmit(view);
    const summary = await findSummary();
    expect(within(summary).getByRole("link").textContent).toBe(
      "Enter hearing date"
    );
  });
});

describe("Details: no template", () => {
  async function choose(
    user: ReturnType<typeof userEvent.setup>,
    name: string | RegExp
  ) {
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    await user.click(await screen.findByRole("option", { name }));
  }

  it("offers 'None. Dictate and copy the text out', which hides the questions and the Submit", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await screen.findByLabelText("Case number");
    expect(shell.primaryAction).toBeDefined();
    await choose(user, "None. Dictate and copy the text out");

    expect(
      await screen.findByText(/Without a template there are no questions/)
    ).toBeTruthy();
    expect(screen.queryByLabelText("Case number")).toBeNull();
    // No hearing to submit: the dictation is text to copy out (workspace-13).
    expect(shell.primaryAction).toBeUndefined();
    expect(shell.detailsMissing).toBeUndefined();
    expect(screen.queryByRole("heading", { name: /to answer/ })).toBeNull();
  });

  it("keeps the answers: choosing the template again brings them back, with no confirm", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await choose(user, "None. Dictate and copy the text out");
    expect(confirm).not.toHaveBeenCalled();
    await choose(user, "Judgment");
    expect(confirm).not.toHaveBeenCalled();
    expect(
      ((await screen.findByLabelText("Case number")) as HTMLInputElement).value
    ).toBe("1/2026");
    // Autosave kept the draft's template and answers while none was chosen (SD-15's spirit).
    await waitFor(() => expect(h.putLiveDraft).toHaveBeenCalled(), {
      timeout: 3000,
    });
    expect(h.putLiveDraft.mock.calls.at(-1)?.[1]).toEqual(
      expect.objectContaining({
        template: expect.objectContaining({
          id: JUDGMENT.id,
          values: { Reference: "1/2026" },
        }),
      })
    );
  });
});

describe("Details: a restored draft's template (DIAAT-339, 414)", () => {
  function draftWith(template: {
    id: string;
    values: Record<string, string>;
    revision?: string;
  }) {
    h.getLiveDraft.mockResolvedValueOnce({
      transcript: { background: [], evidence: [], facts: [] },
      form_data: { template },
      saved_at: new Date().toISOString(),
    });
  }
  const CHANGED: AvailableTemplate = { ...JUDGMENT, revision: "r2" };

  it("tells that the template has changed, on the page, and not as a toast", async () => {
    h.fetchRevision.mockResolvedValue(JUDGMENT);
    draftWith({
      id: JUDGMENT.id,
      values: { Reference: "1/2026" },
      revision: "r1",
    });
    const info = vi.spyOn(toast, "info");
    await renderDetails([CHANGED]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Restore" }));

    const notice = await within(detailsSection()).findByText(
      "Judgment has changed since you started this draft. It keeps the version you started with."
    );
    expect(notice.closest("[role=status]")).toBeTruthy();
    expect(info).not.toHaveBeenCalledWith(
      expect.stringMatching(/has changed since you started/),
      expect.anything()
    );
    expect(
      (screen.getByLabelText("Case number") as HTMLInputElement).value
    ).toBe("1/2026");
  });

  it("says a template is no longer offered, on the page", async () => {
    h.fetchRevision.mockResolvedValue(JUDGMENT);
    draftWith({
      id: JUDGMENT.id,
      values: { Reference: "1/2026" },
      revision: "r1",
    });
    await renderDetails([REASONS]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    expect(
      await within(detailsSection()).findByText(
        "Judgment is no longer offered for new documents. You can still finish this draft with it."
      )
    ).toBeTruthy();
  });

  it("says the saved answers are for a template no longer offered, until another is answered", async () => {
    h.fetchRevision.mockRejectedValue(
      new TemplateRefusedError("gone", [], 404)
    );
    draftWith({ id: JUDGMENT.id, values: { Reference: "1/2026" } });
    await renderDetails([REASONS]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    const text =
      "The template your saved answers were for is no longer offered. They stay saved until you answer another template.";
    expect(await within(detailsSection()).findByText(text)).toBeTruthy();
    await user.click(await screen.findByRole("radio", { name: "Yes" }));
    await waitFor(() =>
      expect(within(detailsSection()).queryByText(text)).toBeNull()
    );
  });

  it("stays when the template could not be loaded, and has Try again", async () => {
    h.fetchRevision
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(JUDGMENT);
    draftWith({
      id: JUDGMENT.id,
      values: { Reference: "1/2026" },
      revision: "r1",
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await renderDetails([CHANGED]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Restore" }));

    const failed =
      "The template this draft was started with could not be loaded, so Hearing details is not shown.";
    expect(await within(detailsSection()).findByText(failed)).toBeTruthy();
    expect(screen.queryByLabelText("Case number")).toBeNull();
    await user.click(
      within(detailsSection()).getByRole("button", { name: "Try again" })
    );
    expect(await screen.findByLabelText("Case number")).toBeTruthy();
    await waitFor(() =>
      expect(within(detailsSection()).queryByText(failed)).toBeNull()
    );
  });
});

describe("Details: keyboard only", () => {
  it("fills in the questions, and submits, with the keyboard alone", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        blob_path: "b",
        document_blob_path: "d",
        document_download_url: "u",
        transcription_id: "t",
        message: "ok",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    await renderDetails([TEXT_ONLY]);
    await screen.findByLabelText("Case number");

    // Tab to the first question, past the record control above it.
    const caseNumber = screen.getByLabelText("Case number");
    for (let i = 0; i < 15 && document.activeElement !== caseNumber; i += 1) {
      await user.tab();
    }
    expect(document.activeElement).toBe(caseNumber);
    await user.keyboard("1/2026");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Venue"));
    await user.keyboard("Leeds");

    // The header's Submit hearing button (the tabs draw none) is before the form in the page, so
    // Shift+Tab reaches it; it is used with Enter.
    const submit = screen.getByRole("button", { name: "Submit hearing" });
    for (let i = 0; i < 30 && document.activeElement !== submit; i += 1) {
      await user.tab({ shift: true });
    }
    expect(document.activeElement).toBe(submit);
    await user.keyboard("{Enter}");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.template_id).toBe(TEXT_ONLY.id);
    expect(body.values).toEqual({ Reference: "1/2026", Venue: "Leeds" });
    expect(querySummary()).toBeNull();
  });
});

describe("Details: arriving from the Decision tab with #f-<tag> (DIAAT-541)", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("puts focus on the question named by the hash when Details comes on show", async () => {
    window.history.replaceState(
      null,
      "",
      "/hearing/current/details#f-Reference"
    );
    await renderDetails();
    const box = await screen.findByLabelText("Case number");
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("finds a question whose tag has a space and a slash", async () => {
    const odd: AvailableTemplate = {
      ...TEXT_ONLY,
      fields: [
        { ...TEXT_ONLY.fields[0], tag: "Case no/1 a" },
        TEXT_ONLY.fields[1],
      ],
    };
    window.history.replaceState(
      null,
      "",
      "/hearing/current/details#f-Case-20-no-2f-1-20-a"
    );
    await renderDetails([odd]);
    const box = await screen.findByLabelText("Case number");
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("waits for the tab to come on show, then focuses", async () => {
    window.history.replaceState(null, "", "/hearing/current/details#f-Venue");
    const view = await renderDetails([TEXT_ONLY], "notes");
    // Venue is the second question: the form is mounted, hidden, while Notes is on show.
    await waitFor(() =>
      expect(document.getElementById("details-field-1")).not.toBeNull()
    );
    const box = document.getElementById("details-field-1") as HTMLElement;
    expect(document.activeElement).not.toBe(box);
    view.rerender(<Workspace tab="details" />);
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("does nothing for a hash that names no question, or none", async () => {
    window.history.replaceState(null, "", "/hearing/current/details#f-Nope");
    await renderDetails();
    const box = await screen.findByLabelText("Case number");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).not.toBe(box);
  });
});
