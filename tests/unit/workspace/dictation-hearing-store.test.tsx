import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  it as vitestIt,
} from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { useDictationContext } from "@/components/workspace/dictation/dictation-context";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import {
  useWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import type { HearingRecord } from "@/lib/hearings/records-api";
import { LiveDraftError } from "@/lib/live-draft-errors";
import type { AvailableTemplate } from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-554, DIAAT-558, DIAAT-559, D30, D41 (workspace-26): the dictation workspace on a hearing
// entity. The judge's work is the hearing's own (its store, not the live draft: no restore offer,
// no 24-hour warning), a failed read never lets a save go over what may be there, the hearing's
// template starts the form, the case reference is the one stored field, and a submission is made
// into the hearing and does not delete its notes.

const h = vi.hoisted(() => ({
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  getWorkspace: vi.fn(),
  fetchTemplateRevision: vi.fn(),
  putWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  patchRecord: vi.fn(),
  fetchTemplates: vi.fn(),
  speech: { current: null as any },
  push: vi.fn(),
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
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
    useEffect(() => undefined, []);
    return <div>Transcript area</div>;
  },
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: h.fetchTemplates,
  fetchTemplateRevision: h.fetchTemplateRevision,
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
vi.mock("@/lib/live-draft-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-draft-api")>()),
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));
vi.mock("@/lib/hearing-workspace-api", () => ({
  getHearingWorkspace: h.getWorkspace,
  putHearingWorkspace: h.putWorkspace,
  deleteHearingWorkspace: h.deleteWorkspace,
  isWorkspaceChanged: () => false,
}));
vi.mock("@/lib/hearings/records-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hearings/records-api")>()),
  patchHearingRecord: h.patchRecord,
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

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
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
  fields: [text("Reference", "Case number"), text("Outcome", "Outcome", false)],
};
const REASONS: AvailableTemplate = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Short reasons",
  service: null,
  fields: [text("Ref", "Reference"), text("Why", "Reasons", false)],
};

const RECORD: HearingRecord = {
  hearing_id: ID,
  case_reference: "PA/05217/2025",
  hearing_date: "2026-12-09",
  template: null,
  template_state: null,
  durable: true,
  day_count: 0,
  dictation_ids: [],
  has_workspace: false,
};
const withTemplate = (
  template: AvailableTemplate,
  revision: string | null = null
): HearingRecord => ({
  ...RECORD,
  template: { id: template.id, name: template.name, revision, version: 1 },
  template_state: "current",
});

let seenContext: ReturnType<typeof useDictationContext> = null;
let seenExtras: ReturnType<typeof useWorkspaceExtras> = {};
let seenWorkspace: ReturnType<typeof useWorkspace> = null;
function Probe() {
  seenContext = useDictationContext();
  seenWorkspace = useWorkspace();
  return null;
}
function ShellProbe() {
  seenExtras = useWorkspaceExtras();
  return null;
}

function Hearing({
  tab = "notes",
  record = RECORD,
}: {
  tab?: "notes" | "details" | "transcript";
  record?: HearingRecord;
}) {
  return (
    <HearingWorkspaceProvider
      hearingId={ID}
      initialHearing={null}
      initialRecord={record}
    >
      <WorkspaceExtrasProvider>
        <ShellProbe />
        <ToastHost />
        <DictationWorkspace layout="workspace" tab={tab}>
          <Probe />
        </DictationWorkspace>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

async function renderHearing(
  props: Parameters<typeof Hearing>[0] = {},
  templates: AvailableTemplate[] = [JUDGMENT, REASONS]
) {
  h.fetchTemplates.mockResolvedValue(templates);
  const view = render(<Hearing {...props} />);
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
  await waitFor(() => expect(h.getWorkspace).toHaveBeenCalled());
  return view;
}

const entry = (words: string) => ({
  speaker: "Judge",
  text: words,
  timestamp: "00:00",
});
async function dictate(words: string) {
  await act(async () => {
    h.speech.current.onTranscriptChange({ background: [entry(words)] });
  });
}
const SAVED = (words: string, form: object = {}) => ({
  transcript: { background: [entry(words)] },
  form_data: form,
  saved_at: new Date().toISOString(),
});

beforeEach(() => {
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.getWorkspace.mockReset().mockResolvedValue(null);
  h.putWorkspace.mockReset().mockResolvedValue(undefined);
  h.deleteWorkspace.mockReset().mockResolvedValue(undefined);
  h.patchRecord
    .mockReset()
    .mockImplementation(async (_id: string, body: any) => ({
      ...RECORD,
      ...(body.case_reference ? { case_reference: body.case_reference } : {}),
    }));
  h.fetchTemplates.mockReset();
  h.push.mockClear();
  h.speech.current = null;
  seenContext = null;
  seenExtras = {};
  seenWorkspace = null;
  window.sessionStorage.clear();
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the hearing's own store", () => {
  it("reads the hearing's saved work, never the live draft", async () => {
    await renderHearing();
    expect(h.getWorkspace).toHaveBeenCalledTimes(1);
    expect(h.getLiveDraft).not.toHaveBeenCalled();
  });

  it("puts the saved work back with no offer to restore and no 24-hour warning: it is the hearing's", async () => {
    h.getWorkspace.mockResolvedValue(
      SAVED("Held at Taylor House", { notes: "<p>My notes</p>" })
    );
    await renderHearing();
    await waitFor(() =>
      expect(h.speech.current.initialSectionedTranscript.background).toEqual([
        entry("Held at Taylor House"),
      ])
    );
    expect(screen.queryByTestId("restore-offer")).toBeNull();
    expect(screen.queryByText(/will be deleted/i)).toBeNull();
    expect(screen.queryByText(/Unsaved/)).toBeNull();
    expect(seenContext?.wordCount).toBe(4);
  });

  it("says nothing of 24 hours on a hearing's Notes tab or Details tab: its store has no such rule (D38)", async () => {
    await renderHearing({ tab: "notes" });
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Your answers are saved automatically with this hearing."
      )
    );
    // Both panels are mounted (the hidden one is not drawn, but its text is in the page).
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/24 hours/);
    expect(text).not.toMatch(/restored within/);
    expect(text).toContain(
      "Your transcript, hearing details and notes are saved automatically with this hearing."
    );
    expect(text).toContain(
      "Your answers are saved automatically with this hearing."
    );
  });

  it("keeps the live 24-hour sentences for the live draft", async () => {
    h.fetchTemplates.mockResolvedValue([JUDGMENT]);
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <DictationWorkspace layout="workspace" tab="notes" />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    await waitFor(() => expect(h.getLiveDraft).toHaveBeenCalled());
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Your transcript, hearing details and notes are saved automatically and can be restored within 24 hours if you leave this page."
      )
    );
    expect(document.body.textContent).toContain(
      "Your answers are saved with your draft and can be restored within 24 hours if you leave this page."
    );
  });

  it("is an empty page for a hearing with nothing saved, and saves nothing until there is work", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(h.putWorkspace).not.toHaveBeenCalled();
    expect(h.putLiveDraft).not.toHaveBeenCalled();
  });

  it("saves what is dictated to the hearing's workspace, and never to the live draft", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() => expect(h.putWorkspace).toHaveBeenCalled(), {
      timeout: 4000,
    });
    expect(h.putWorkspace.mock.calls.at(-1)?.[0]).toBe(ID);
    expect(h.putWorkspace.mock.calls.at(-1)?.[1]).toEqual({
      background: [entry("Proceedings commenced")],
    });
    expect(h.putLiveDraft).not.toHaveBeenCalled();
  });

  it("does not save over a hearing whose saved work could not be read, and says so", async () => {
    h.getWorkspace.mockRejectedValue(
      new LiveDraftError("network", "Failed to fetch hearing workspace")
    );
    await renderHearing();
    // The words are the hearing's notes', not the live draft's "earlier session", and the alert
    // cannot be dismissed while work is on the page: nothing typed is being saved.
    expect(
      await screen.findByText("This hearing's notes could not be loaded")
    ).toBeTruthy();
    expect(screen.queryByText(/earlier session/)).toBeNull();
    await dictate("Proceedings commenced");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(
      screen.getByText(
        "This hearing's notes could not be loaded, so nothing you type will be saved."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /dismiss/i })).toBeNull();
    // The work saved there may be what the judge would have lost: nothing is written over it.
    expect(h.putWorkspace).not.toHaveBeenCalled();
    expect(h.putLiveDraft).not.toHaveBeenCalled();
  });

  it("refuses Record, truthfully, when the saved work could not be read: it is not 'still loading'", async () => {
    const info = vi.spyOn(toast, "info");
    h.getWorkspace.mockRejectedValue(
      new LiveDraftError("network", "Failed to fetch hearing workspace")
    );
    await renderHearing();
    await screen.findByText("This hearing's notes could not be loaded");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    expect(info).toHaveBeenCalledWith(
      "This hearing's notes could not be loaded, so nothing you type will be saved. Reload the page."
    );
    expect(info).not.toHaveBeenCalledWith(
      expect.stringMatching(/still loading/)
    );
    expect(h.speech.current.recordingActive).toBe(false);
  });

  it("refuses Record while the saved work is still loading, and says why", async () => {
    const info = vi.spyOn(toast, "info");
    h.getWorkspace.mockReturnValue(new Promise(() => undefined));
    await renderHearing();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    expect(info).toHaveBeenCalledWith(
      "This hearing's saved notes are still loading. Wait a moment, then press Record."
    );
    expect(h.speech.current.recordingActive).toBe(false);
  });

  it("lets Record start once the saved work has been read", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    expect(h.speech.current.recordingActive).toBe(true);
  });

  it("offers work typed before the saved work arrived as a choice, never replacing it", async () => {
    let arrive: (value: unknown) => void = () => undefined;
    h.getWorkspace.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve;
      })
    );
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Typed first");
    await act(async () => arrive(SAVED("Saved earlier")));
    const offer = await screen.findByTestId("restore-offer");
    // A hearing's store has no 24 hours: no time is promised.
    expect(offer.textContent).not.toMatch(/deleted in/);
    expect(h.putWorkspace).not.toHaveBeenCalled();
    // It is the hearing's notes, not an "Unsaved dictation", and Discard says what it deletes.
    expect(
      within(offer).getByText(/Notes saved with this hearing, last saved/)
    ).toBeTruthy();
    expect(screen.queryByText(/Unsaved (work|transcript) found/)).toBeNull();
    await userEvent.click(
      within(offer).getByRole("button", { name: "Discard" })
    );
    expect(
      await screen.findByText("Discard this hearing's saved notes?")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "They will be deleted from this hearing now. You can't get them back."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Discard the unsaved dictation?")).toBeNull();
  });

  it("clears the hearing's saved work when the dictation is discarded", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() => expect(h.putWorkspace).toHaveBeenCalled(), {
      timeout: 4000,
    });
    await act(async () => {
      await seenContext?.discardDraft();
    });
    expect(h.deleteWorkspace).toHaveBeenCalledTimes(1);
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
  });

  it("says when the saved work was deleted, so an open decision reads it again (DIAAT-539 AC 1.1.7)", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() => expect(h.putWorkspace).toHaveBeenCalled(), {
      timeout: 4000,
    });
    expect(seenContext?.workSaved?.deletedAt ?? null).toBeNull();
    const before = Date.now();
    await act(async () => {
      await seenContext?.discardDraft();
    });
    expect(seenContext?.workSaved?.deletedAt).toBeGreaterThanOrEqual(before);
  });
});

describe("the hearing's template", () => {
  it("starts the form on the template the hearing is pinned to, not the first on offer", async () => {
    await renderHearing({ tab: "details", record: withTemplate(REASONS) });
    await waitFor(() =>
      expect(seenContext?.templateName).toBe("Short reasons")
    );
  });

  it("starts on the first template when the hearing has none", async () => {
    await renderHearing({ tab: "details" });
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
  });

  it("puts a restore's answers in only once the saved template's version is read, keeping the other saved answers", async () => {
    let give: (template: AvailableTemplate) => void = () => undefined;
    h.fetchTemplateRevision.mockReturnValue(
      new Promise<AvailableTemplate>((resolve) => {
        give = resolve;
      })
    );
    // The answers were saved against an older version of the template than the one offered now.
    h.getWorkspace.mockResolvedValue(
      SAVED("Words", {
        template: {
          id: JUDGMENT.id,
          revision: "rev-1",
          values: { Outcome: "Allowed" },
        },
      })
    );
    await renderHearing({ tab: "details" }, [
      { ...JUDGMENT, revision: "rev-2" },
      REASONS,
    ]);
    await waitFor(() => expect(h.fetchTemplateRevision).toHaveBeenCalled());

    act(() => {
      void seenContext?.answers?.applyStoredAnswers?.({ Reference: "OLD/9" });
    });
    await act(async () => give({ ...JUDGMENT, revision: "rev-1" }));

    await waitFor(() =>
      expect(seenContext?.answers?.values).toEqual({
        Outcome: "Allowed",
        Reference: "OLD/9",
      })
    );
  });

  it("keeps the template the saved answers are for over the pin", async () => {
    h.getWorkspace.mockResolvedValue(
      SAVED("Words", {
        template: { id: JUDGMENT.id, values: { Outcome: "Allowed" } },
      })
    );
    await renderHearing({ tab: "details", record: withTemplate(REASONS) });
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
  });

  it("pins the hearing to the template the judge chooses", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    await user.click(
      await screen.findByRole("option", { name: "Short reasons" })
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Use “Short reasons”",
      })
    );
    await waitFor(() =>
      expect(h.patchRecord).toHaveBeenCalledWith(ID, {
        template_id: REASONS.id,
      })
    );
  });

  it("says so when the hearing could not be moved to the template, and keeps the answers", async () => {
    const error = vi.spyOn(toast, "error");
    h.patchRecord.mockRejectedValue(new Error("refused"));
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    await user.click(
      await screen.findByRole("option", { name: "Short reasons" })
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Use “Short reasons”",
      })
    );
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("could not be moved to that template")
      )
    );
  });
});

describe("a hearing with no template saved (one made by an upload)", () => {
  const pins = () =>
    h.patchRecord.mock.calls.filter(([, body]) => "template_id" in body);
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

  it("is not given a template by only being opened", async () => {
    await renderHearing({ tab: "details" }, [JUDGMENT]);
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
    await settle();
    expect(pins()).toEqual([]);
  });

  it("is given the template on show, once, when the judge answers its questions: the only one has no chooser", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details" }, [
      { ...JUDGMENT, revision: "rev-1" },
    ]);
    await user.type(await screen.findByLabelText(/Outcome/), "Allowed");
    await waitFor(() =>
      expect(pins()).toEqual([
        [ID, { template_id: JUDGMENT.id, template_revision: "rev-1" }],
      ])
    );
  });

  it("is given it when the judge dictates", async () => {
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() =>
      expect(pins()).toEqual([[ID, { template_id: JUDGMENT.id }]])
    );
  });

  it("is given the template its saved answers are for, not the first on offer", async () => {
    h.getWorkspace.mockResolvedValue(
      SAVED("Words", {
        template: { id: REASONS.id, values: { Why: "Because" } },
      })
    );
    await renderHearing({ tab: "details" });
    await waitFor(() =>
      expect(pins()).toEqual([[ID, { template_id: REASONS.id }]])
    );
  });

  it("is given none while its saved work could not be read", async () => {
    h.getWorkspace.mockRejectedValue(
      new LiveDraftError("network", "Failed to fetch hearing workspace")
    );
    await renderHearing();
    await screen.findByText("This hearing's notes could not be loaded");
    await dictate("Proceedings commenced");
    await settle();
    expect(pins()).toEqual([]);
  });

  it("is given none when the judge chose no template", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details" });
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    await user.click(await screen.findByRole("option", { name: /^None/ }));
    await dictate("Proceedings commenced");
    await settle();
    expect(pins()).toEqual([]);
  });

  it("leaves a hearing that has a template as it is", async () => {
    await renderHearing({ record: withTemplate(REASONS) });
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await settle();
    expect(pins()).toEqual([]);
  });

  it("keeps a case reference saved meanwhile when the template's reply comes late", async () => {
    let answerPin: (record: HearingRecord) => void = () => undefined;
    h.patchRecord.mockImplementation((_id: string, body: any) =>
      "template_id" in body
        ? new Promise((resolve) => {
            answerPin = resolve;
          })
        : Promise.resolve({ ...RECORD, case_reference: body.case_reference })
    );
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() => expect(pins()).toHaveLength(1));
    await act(async () => {
      await seenWorkspace?.saveCaseReference?.("PA/00001/2026");
    });
    await act(async () => answerPin(withTemplate(JUDGMENT)));
    expect(seenWorkspace?.record?.template?.id).toBe(JUDGMENT.id);
    expect(seenWorkspace?.record?.case_reference).toBe("PA/00001/2026");
  });

  it("says so once when it is refused, and does not keep asking", async () => {
    const error = vi.spyOn(toast, "error");
    h.patchRecord.mockRejectedValue(new Error("refused"));
    await renderHearing();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await dictate("Proceedings commenced");
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("template could not be saved")
      )
    );
    await dictate("Proceedings commenced at ten");
    await settle();
    expect(pins()).toHaveLength(1);
  });
});

describe("one stored case reference (D41)", () => {
  // The answer is stored after a 2 s pause, and these tests wait for it in real time.
  const it = (name: string, fn: () => Promise<void>) =>
    vitestIt(name, fn, 20_000);
  const answer = () =>
    (screen.getByLabelText(/Case number/) as HTMLInputElement).value;

  it("starts the Case number answer as the stored reference, and says where it comes from", async () => {
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    expect(
      screen.getByText(
        "This is the hearing's case reference. Changing it here changes it for the whole hearing."
      )
    ).toBeTruthy();
    // It is shown, not saved as the judge's own answer: nothing is saved until there is work.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(h.putWorkspace).not.toHaveBeenCalled();
  });

  it("counts it as answered: the required question is not missing", async () => {
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    expect(seenContext?.missingCount).toBe(0);
  });

  it("stores what the judge types in the answer on the hearing, once they pause", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026");
    expect(h.patchRecord).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(h.patchRecord).toHaveBeenCalledWith(ID, {
          case_reference: "PA/00001/2026",
        }),
      { timeout: 5000 }
    );
    expect(h.patchRecord).toHaveBeenCalledTimes(1);
    expect(answer()).toBe("PA/00001/2026");
  });

  it("does not store an answer the API would refuse, so the stored reference is never emptied", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    await user.clear(screen.getByLabelText(/Case number/));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(h.patchRecord).not.toHaveBeenCalled();
  });

  it("says when the reference could not be stored", async () => {
    const error = vi.spyOn(toast, "error");
    h.patchRecord.mockRejectedValue(new Error("refused"));
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026");
    await waitFor(
      () =>
        expect(error).toHaveBeenCalledWith(
          "The case reference could not be changed. Try again."
        ),
      { timeout: 5000 }
    );
  });

  it("follows the header: a changed stored reference changes an answer the judge had given", async () => {
    const user = userEvent.setup();
    const view = await renderHearing({
      tab: "details",
      record: withTemplate(JUDGMENT),
    });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026");
    await waitFor(() => expect(h.patchRecord).toHaveBeenCalled(), {
      timeout: 5000,
    });
    // The header changes it again (the record is the one stored field).
    view.rerender(
      <Hearing
        tab="details"
        record={{ ...RECORD, case_reference: "PA/00001/2026" }}
      />
    );
    expect(answer()).toBe("PA/00001/2026");
  });

  it("follows the header back to a value the answer once sent (X, Y, X): the two never drift", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026"); // X, typed in the answer
    await waitFor(() => expect(h.patchRecord).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(answer()).toBe("PA/00001/2026"));
    // Y, from the header: the answer follows.
    await act(async () => {
      await seenWorkspace?.saveCaseReference?.("PA/00002/2026");
    });
    await waitFor(() => expect(answer()).toBe("PA/00002/2026"));
    // X again, from the header: the answer follows, so it is not left on Y.
    await act(async () => {
      await seenWorkspace?.saveCaseReference?.("PA/00001/2026");
    });
    await waitFor(() => expect(answer()).toBe("PA/00001/2026"));
    expect(seenWorkspace?.caseReference).toBe("PA/00001/2026");
  });

  it("drops a typed value still waiting when the header stores another: the answer follows the header and nothing older is sent after it", async () => {
    const user = userEvent.setup();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026"); // Z, typed: its pause has not run out
    expect(h.patchRecord).not.toHaveBeenCalled();
    // Y, from the header, before Z was sent.
    await act(async () => {
      await seenWorkspace?.saveCaseReference?.("PA/00002/2026");
    });
    await waitFor(() => expect(answer()).toBe("PA/00002/2026"));
    // Wait out the pause Z had: it must not be sent.
    await new Promise((resolve) => setTimeout(resolve, 2400));
    expect(h.patchRecord).toHaveBeenCalledTimes(1);
    expect(h.patchRecord).toHaveBeenCalledWith(ID, {
      case_reference: "PA/00002/2026",
    });
    expect(seenWorkspace?.caseReference).toBe("PA/00002/2026");
    expect(answer()).toBe("PA/00002/2026");
  });

  it("sends one write at a time, so a slow earlier write cannot land after a later one or overwrite what was typed", async () => {
    const user = userEvent.setup();
    const released: Array<() => void> = [];
    h.patchRecord.mockImplementation(
      (_id: string, body: any) =>
        new Promise((resolve) => {
          released.push(() =>
            resolve({ ...RECORD, case_reference: body.case_reference })
          );
        })
    );
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(answer()).toBe("PA/05217/2025"));
    const field = screen.getByLabelText(/Case number/);
    await user.clear(field);
    await user.type(field, "PA/00001/2026");
    await waitFor(() => expect(h.patchRecord).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    // The judge types on while the first write is still out.
    await user.clear(field);
    await user.type(field, "PA/00003/2026");
    await new Promise((resolve) => setTimeout(resolve, 2500));
    // The second waits for the first.
    expect(h.patchRecord).toHaveBeenCalledTimes(1);
    await act(async () => released[0]());
    await waitFor(() => expect(h.patchRecord).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    // The late first answer did not put its older value back in the answer.
    expect(answer()).toBe("PA/00003/2026");
    await act(async () => released[1]());
    await waitFor(() =>
      expect(seenWorkspace?.caseReference).toBe("PA/00003/2026")
    );
    expect(answer()).toBe("PA/00003/2026");
  });

  it("is not sent anywhere for the live draft: no record, no stored reference", async () => {
    h.fetchTemplates.mockResolvedValue([JUDGMENT]);
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <DictationWorkspace layout="workspace" tab="details" />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    await waitFor(() => expect(h.getLiveDraft).toHaveBeenCalled());
    expect(h.getWorkspace).not.toHaveBeenCalled();
    expect(
      ((await screen.findByLabelText(/Case number/)) as HTMLInputElement).value
    ).toBe("");
    expect(
      screen.queryByText(/This is the hearing's case reference/)
    ).toBeNull();
  });
});

describe("submitting from a hearing", () => {
  function serveSubmission() {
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
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    return fetchMock;
  }

  it("is made into the hearing, answers the case number from the stored reference, and keeps the hearing's notes", async () => {
    const fetchMock = serveSubmission();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
    await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
    await dictate("Proceedings commenced");
    await act(async () => seenExtras.primaryAction?.onClick());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.hearing_id).toBe(ID);
    expect(body.values).toEqual({ Reference: "PA/05217/2025" });
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    // The hearing's notes and answers are the hearing's: a submission does not delete them.
    expect(h.deleteWorkspace).not.toHaveBeenCalled();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
  });

  it("writes the last edits to the hearing before the page is left", async () => {
    serveSubmission();
    await renderHearing({ tab: "details", record: withTemplate(JUDGMENT) });
    await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
    await dictate("Last words");
    await act(async () => seenExtras.primaryAction?.onClick());
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    expect(h.putWorkspace).toHaveBeenCalled();
    expect(h.putWorkspace.mock.calls.at(-1)?.[1]).toEqual({
      background: [entry("Last words")],
    });
  });

  it("is made with no hearing for the live draft, which the submission deletes, as before", async () => {
    const fetchMock = serveSubmission();
    h.fetchTemplates.mockResolvedValue([JUDGMENT]);
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <ShellProbe />
          <DictationWorkspace layout="workspace" tab="details" />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Case number/), "AB/1");
    await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
    await act(async () => seenExtras.primaryAction?.onClick());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).not.toHaveProperty("hearing_id");
    await waitFor(() => expect(h.deleteLiveDraft).toHaveBeenCalled());
    expect(h.deleteWorkspace).not.toHaveBeenCalled();
  });
});

describe("a hearing's Transcript tab", () => {
  it("keeps the dictation mounted but draws neither Notes nor Details, and no dock unless recording", async () => {
    await renderHearing({ tab: "transcript" });
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    const panels = document.querySelector("[data-slot=workspace-notes]")
      ?.parentElement as HTMLElement;
    expect(panels.hasAttribute("hidden")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Record/ })).toBeNull();
  });

  it("keeps the dock while a recording runs, so it can be paused (SD-22)", async () => {
    const view = await renderHearing({ tab: "notes" });
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    expect(h.speech.current.recordingActive).toBe(true);
    view.rerender(<Hearing tab="transcript" />);
    expect(h.speech.current.recordingActive).toBe(true);
    expect(screen.getByRole("button", { name: /Pause/ })).toBeTruthy();
  });
});
