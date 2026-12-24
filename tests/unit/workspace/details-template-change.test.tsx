import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import {
  useWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { useWorkspaceTitle } from "@/components/workspace/use-workspace-title";
import type { AvailableTemplate } from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-547, workspace-17: changing template on the Details tab (S-4.3, SD-15). A dialog says
// what carries over, what is not used, what is new and what happens to the dictation; the chooser
// keeps its value until the judge chooses the new one; nothing is deleted; switching back gives
// the answers back; the draft keeps them beside the template.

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

const text = (tag: string, label: string, required = true) => ({
  tag,
  label,
  type: "text" as const,
  required,
  options: [],
});

const JUDGMENT: AvailableTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Judgment",
  service: null,
  sections: [
    { tag: "Background", label: "Background" },
    { tag: "Findings", label: "Findings" },
  ],
  fields: [
    text("Reference", "Case number"),
    text("Appellant", "Appellant name"),
    text("Venue", "Venue", false),
  ],
};
const REASONS: AvailableTemplate = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Short reasons",
  service: null,
  sections: [{ tag: "Findings", label: "Findings" }],
  fields: [
    text("Reference", "Case number"),
    text("Outcome", "Outcome"),
    text("Note", "Note", false),
  ],
};

let shell: ReturnType<typeof useWorkspaceExtras> = {};
function ShellProbe() {
  shell = useWorkspaceExtras();
  return null;
}
function TitleProbe() {
  useWorkspaceTitle(["Hearing", "Details"]);
  return null;
}

function Workspace() {
  return (
    <WorkspaceExtrasProvider>
      <ShellProbe />
      <TitleProbe />
      <ToastHost />
      <DictationWorkspace layout="workspace" tab="details" />
    </WorkspaceExtrasProvider>
  );
}

async function renderDetails(templates: AvailableTemplate[]) {
  h.fetchTemplates.mockResolvedValue(templates);
  const view = render(<Workspace />);
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
  return view;
}

const detailsSection = () =>
  document.querySelector("[data-slot=workspace-details]") as HTMLElement;
const dialog = () => screen.findByRole("alertdialog");
const chooser = () => screen.findByRole("combobox", { name: "Template" });
const answerOf = (label: string | RegExp) =>
  (screen.getByLabelText(label) as HTMLInputElement).value;

async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await chooser());
  await user.click(await screen.findByRole("option", { name }));
}

beforeEach(() => {
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset();
  h.fetchRevision.mockReset();
  h.push.mockClear();
  h.speech.current = null;
  shell = {};
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Details: changing the template (S-4.3)", () => {
  it("opens a dialog that lists Carried over, Not used, New questions and Your dictation, and changes nothing yet", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.type(screen.getByLabelText("Appellant name"), "A Person");
    await pick(user, "Short reasons");

    const box = await dialog();
    expect(
      within(box).getByRole("heading", {
        name: "Use \u201CShort reasons\u201D instead?",
      })
    ).toBeTruthy();
    expect(box.textContent).toContain("Nothing is deleted.");
    const block = (title: RegExp) =>
      within(box).getByRole("heading", { name: title })
        .parentElement as HTMLElement;
    expect(
      within(block(/Carried over \(1\)/)).getByText("Case number")
    ).toBeTruthy();
    expect(
      within(block(/Not used by the new template \(1\)/)).getByText(
        "Appellant name"
      )
    ).toBeTruthy();
    const added = block(/New questions to answer \(2\)/);
    expect(within(added).getByText("Outcome")).toBeTruthy();
    // An optional new question says so; a required one has no mark.
    expect(within(added).getByText("Note (optional)")).toBeTruthy();
    expect(
      within(block(/Your dictation/)).getByText("Nothing is lost.")
    ).toBeTruthy();
    expect(
      within(box).getByRole("button", { name: "Keep \u201CJudgment\u201D" })
    ).toBeTruthy();
    expect(
      within(box).getByRole("button", { name: "Use \u201CShort reasons\u201D" })
    ).toBeTruthy();

    // Not changed until it is chosen, and the live window.confirm is not used.
    expect(confirm).not.toHaveBeenCalled();
    // (The page behind the dialog is hidden from the role queries.)
    expect(document.getElementById("template-choice")?.textContent).toContain(
      "Judgment"
    );
  });

  it("'Keep' changes nothing, and so does Escape, and focus goes back to the chooser", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");

    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Keep/ })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await chooser()).textContent).toContain("Judgment");
    expect(answerOf("Case number")).toBe("1/2026");
    expect(document.activeElement).toBe(await chooser());

    await pick(user, "Short reasons");
    await dialog();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await chooser()).textContent).toContain("Judgment");
    expect(answerOf("Case number")).toBe("1/2026");
    expect(document.activeElement).toBe(await chooser());
  });

  it("keeps focus inside the dialog, starting on Keep", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await screen.findByLabelText("Case number");
    await pick(user, "Short reasons");
    const box = await dialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(box).getByRole("button", { name: /^Keep/ })
      )
    );
    await user.tab();
    expect(box.contains(document.activeElement)).toBe(true);
    await user.tab();
    await user.tab();
    expect(box.contains(document.activeElement)).toBe(true);
  });

  it("uses the new template, carries answers by tag, and gives the kept ones back on the way back", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.type(screen.getByLabelText("Appellant name"), "A Person");

    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await chooser()).textContent).toContain("Short reasons");
    expect(answerOf("Case number")).toBe("1/2026");
    expect(screen.queryByLabelText("Appellant name")).toBeNull();
    // The rail counts what the new template still needs.
    expect(
      await screen.findByRole("heading", { name: "1 question to answer" })
    ).toBeTruthy();

    // And back: the kept answer is there again, and the dialog says it carries.
    await pick(user, "Judgment");
    const box = await dialog();
    expect(
      within(
        within(box).getByRole("heading", { name: /Carried over \(2\)/ })
          .parentElement as HTMLElement
      ).getByText("Appellant name")
    ).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: /^Use/ }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(answerOf("Case number")).toBe("1/2026");
    expect(answerOf("Appellant name")).toBe("A Person");
    // And again, so more than one round is lost to nothing.
    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await pick(user, "Judgment");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(answerOf("Appellant name")).toBe("A Person");
  });

  it("is shown also when there are no answers, so the judge sees what the new template asks", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await screen.findByLabelText("Case number");
    await pick(user, "Short reasons");
    const box = await dialog();
    expect(
      within(box).getByRole("heading", { name: "Carried over (0)" })
    ).toBeTruthy();
    expect(within(box).getAllByText("None").length).toBeGreaterThan(0);
  });

  it("does not ask when the judge chooses none, as before", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await pick(user, "None. Dictate and copy the text out");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(
      await screen.findByText(/Without a template there are no questions/)
    ).toBeTruthy();
  });

  it("from none to another template, 'Keep' says no template", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await screen.findByLabelText("Case number");
    await pick(user, "None. Dictate and copy the text out");
    await pick(user, "Short reasons");
    expect(
      within(await dialog()).getByRole("button", {
        name: "Keep \u201Cno template\u201D",
      })
    ).toBeTruthy();
  });

  it("lists dictated sections the new template does not print, and keeps the text", async () => {
    const user = userEvent.setup();
    h.getLiveDraft.mockResolvedValueOnce({
      transcript: {
        "box:Background": [
          {
            speaker: "Judge",
            text: "The appeal was lodged",
            timestamp: "10:00",
          },
        ],
        "box:Findings": [
          { speaker: "Judge", text: "I find that", timestamp: "10:01" },
        ],
      },
      form_data: { template: { id: JUDGMENT.id, values: {} } },
      saved_at: new Date().toISOString(),
    });
    await renderDetails([JUDGMENT, REASONS]);
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    await screen.findByLabelText("Case number");
    await pick(user, "Short reasons");
    const box = await dialog();
    expect(
      within(box).getByText(
        "Findings carries over. Background stays in your notes but won\u2019t be printed."
      )
    ).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: /^Use/ }));
    // Nothing was deleted: the speech component still holds both sections.
    expect(
      h.speech.current.initialSectionedTranscript["box:Background"]
    ).toHaveLength(1);
  });
});

describe("Details: the draft keeps the answers (SD-15)", () => {
  const lastSaved = () => h.putLiveDraft.mock.calls.at(-1)?.[1];

  it("saves kept answers beside the template, not inside it", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.type(screen.getByLabelText("Appellant name"), "A Person");
    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );

    await waitFor(
      () => expect(lastSaved()?.keptAnswers).toEqual({ Appellant: "A Person" }),
      { timeout: 3000 }
    );
    expect(lastSaved().template).toEqual(
      expect.objectContaining({
        id: REASONS.id,
        values: { Reference: "1/2026" },
      })
    );
  });

  it("restores them, and switching back gives them back after a reload", async () => {
    const user = userEvent.setup();
    h.getLiveDraft.mockResolvedValueOnce({
      transcript: { background: [], evidence: [], facts: [] },
      form_data: {
        template: { id: REASONS.id, values: { Reference: "1/2026" } },
        keptAnswers: { Appellant: "A Person" },
      },
      saved_at: new Date().toISOString(),
    });
    await renderDetails([JUDGMENT, REASONS]);
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(answerOf("Case number")).toBe("1/2026"));
    await pick(user, "Judgment");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() => expect(answerOf("Appellant name")).toBe("A Person"));
  });

  it("keeps answers saved for a template that is no longer offered when another is chosen", async () => {
    const user = userEvent.setup();
    h.fetchRevision.mockRejectedValue(
      Object.assign(new Error("gone"), { status: 404 })
    );
    h.getLiveDraft.mockResolvedValueOnce({
      transcript: { background: [], evidence: [], facts: [] },
      form_data: {
        template: {
          id: "99999999-9999-4999-8999-999999999999",
          values: { Reference: "1/2026", Gone: "x" },
        },
      },
      saved_at: new Date().toISOString(),
    });
    const confirm = vi.spyOn(window, "confirm");
    await renderDetails([JUDGMENT, REASONS]);
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    await screen.findByText(/no longer offered/);
    await pick(user, "Short reasons");
    const box = await dialog();
    expect(
      within(
        within(box).getByRole("heading", { name: /Carried over \(1\)/ })
          .parentElement as HTMLElement
      ).getByText("Case number")
    ).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: /^Use/ }));
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(answerOf("Case number")).toBe("1/2026"));
    await waitFor(
      () => expect(lastSaved()?.keptAnswers).toEqual({ Gone: "x" }),
      { timeout: 3000 }
    );
  });
});

describe("Details: Clear answers is a named confirm that clears the kept answers too", () => {
  it("names what it clears, and does nothing on Cancel", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.type(screen.getByLabelText("Appellant name"), "A Person");
    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Appellant name")).toBeNull()
    );

    await user.click(screen.getByRole("button", { name: "Clear answers" }));
    const box = await dialog();
    expect(
      within(box).getByRole("heading", {
        name: "Clear your answers to \u201CShort reasons\u201D?",
      })
    ).toBeTruthy();
    expect(box.textContent).toContain("1 answer kept from other templates");
    expect(box.textContent).toContain("cannot be undone");
    await user.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(answerOf("Case number")).toBe("1/2026");
    // The kept answer is still kept: it comes back.
    await pick(user, "Judgment");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() => expect(answerOf("Appellant name")).toBe("A Person"));
  });

  it("clears the page's answers and the kept ones, and the draft keeps nothing of them", async () => {
    const user = userEvent.setup();
    await renderDetails([JUDGMENT, REASONS]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.type(screen.getByLabelText("Appellant name"), "A Person");
    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Appellant name")).toBeNull()
    );

    await user.click(screen.getByRole("button", { name: "Clear answers" }));
    await user.click(
      within(await dialog()).getByRole("button", { name: "Clear answers" })
    );
    await waitFor(() => expect(answerOf("Case number")).toBe(""));
    expect(screen.queryByRole("button", { name: "Clear answers" })).toBeNull();
    await pick(user, "Judgment");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() => expect(answerOf("Appellant name")).toBe(""));
    expect(shell.primaryAction).toBeDefined();
  });

  it("is offered when only kept answers are left", async () => {
    const user = userEvent.setup();
    const other: AvailableTemplate = {
      ...REASONS,
      fields: [text("Outcome", "Outcome")],
    };
    await renderDetails([JUDGMENT, other]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await pick(user, "Short reasons");
    await user.click(
      within(await dialog()).getByRole("button", { name: /^Use/ })
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Case number")).toBeNull()
    );
    expect(screen.getByRole("button", { name: "Clear answers" })).toBeTruthy();
    expect(detailsSection()).toBeTruthy();
  });
});
