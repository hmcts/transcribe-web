import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnswerNotStoredError,
  type DecisionAnswers,
  useDecisionAnswers,
} from "@/components/workspace/dictation/dictation-context";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import type { AvailableTemplate } from "@/lib/templates-api";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-541, decision-13b: the dictation workspace hands the Decision tab's Add dialog the answers and
// `setAnswer`. It is Details' own change of answers followed by the draft's write, so these tests hold
// that to the live draft's save path. The mocks are those of `decision-inputs-context.test.tsx`.

const h = vi.hoisted(() => ({
  fetchTemplates: vi.fn(),
  speech: { current: null as any },
  put: vi.fn(),
  getDraft: vi.fn(),
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: { name: "Judge Rowan" },
    loading: false,
    updateUserSettings: vi.fn(),
  }),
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
  getLiveDraft: h.getDraft,
  putLiveDraft: h.put,
  deleteLiveDraft: vi.fn().mockResolvedValue(undefined),
}));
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

const JUDGMENT: AvailableTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Judgment",
  service: null,
  revision: "rev-9",
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Judge",
      label: "Judge",
      type: "text",
      required: false,
      options: [],
      prefill: "judge_name",
    },
  ],
};

let seen: DecisionAnswers | null = null;
function Probe() {
  seen = useDecisionAnswers();
  return null;
}

async function mount(templates: AvailableTemplate[]) {
  h.fetchTemplates.mockResolvedValue(templates);
  render(
    <WorkspaceExtrasProvider>
      <DictationWorkspace layout="workspace" tab="decision">
        <Probe />
      </DictationWorkspace>
    </WorkspaceExtrasProvider>
  );
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
  await waitFor(() => expect(seen?.template).not.toBeNull());
}

beforeEach(() => {
  h.fetchTemplates.mockReset();
  h.put.mockReset();
  h.put.mockResolvedValue(undefined);
  h.getDraft.mockReset();
  h.getDraft.mockResolvedValue(null);
  h.speech.current = null;
  seen = null;
  window.sessionStorage.clear();
});

/**
 * Answer as the dialog does. The call is started inside `act` (so React renders the new answer, which
 * `setAnswer` waits for) and awaited outside it: awaiting it inside would wait for a render `act` only
 * flushes when its callback ends.
 */
async function answer(tag: string, value: string | undefined) {
  let pending: Promise<void> = Promise.resolve();
  await act(async () => {
    pending = (seen as DecisionAnswers).setAnswer(tag, value);
    // Awaited below; this only keeps a rejection from being "unhandled" until then.
    pending.catch(() => undefined);
  });
  await pending;
}

/** The form data of the last write to the live draft. */
const lastWrite = () => h.put.mock.calls.at(-1)?.[1] as any;

describe("useDecisionAnswers", () => {
  it("is null outside a dictation workspace", () => {
    render(<Probe />);
    expect(seen).toBeNull();
  });

  it("holds the template and the answers as Details shows them", async () => {
    await mount([JUDGMENT]);
    expect(seen?.template?.id).toBe(JUDGMENT.id);
    expect(seen?.values.Reference).toBeUndefined();
    expect(seen?.yourDetailsHref).toBeTruthy();
  });

  it("has no template when the jurisdiction has none", async () => {
    h.fetchTemplates.mockResolvedValue([]);
    render(
      <WorkspaceExtrasProvider>
        <DictationWorkspace layout="workspace" tab="decision">
          <Probe />
        </DictationWorkspace>
      </WorkspaceExtrasProvider>
    );
    await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
    await waitFor(() => expect(seen).not.toBeNull());
    expect(seen?.template).toBeNull();
  });
});

describe("setAnswer", () => {
  it("changes the answers and writes the draft, resolving once it is stored", async () => {
    await mount([JUDGMENT]);
    await answer("Reference", "ABC/123");
    // The answer is on the page (Details and the preview read it)...
    expect(seen?.values.Reference).toBe("ABC/123");
    // ...and it is in what the live draft stored, which is the one save path.
    expect(h.put).toHaveBeenCalled();
    expect(lastWrite().template.values.Reference).toBe("ABC/123");
    expect(lastWrite().template.id).toBe(JUDGMENT.id);
  });

  it("keeps the answers already given, and a later answer does not lose an earlier one", async () => {
    await mount([JUDGMENT]);
    await answer("Reference", "ABC/123");
    await answer("Judge", "Judge Other");
    expect(lastWrite().template.values).toEqual({
      Reference: "ABC/123",
      Judge: "Judge Other",
    });
  });

  it("clears an answer with undefined", async () => {
    await mount([JUDGMENT]);
    await answer("Reference", "ABC/123");
    await answer("Reference", undefined);
    expect(seen?.values.Reference).toBeUndefined();
  });

  it("rejects when the draft cannot be stored, and the answer stays on the page", async () => {
    await mount([JUDGMENT]);
    h.put.mockRejectedValue(new Error("Failed to fetch"));
    let error: unknown;
    await answer("Reference", "ABC/123").catch((e) => {
      error = e;
    });
    expect(error).toBeInstanceOf(Error);
    expect(seen?.values.Reference).toBe("ABC/123");
  });
});

describe("setAnswer when the draft is not being written", () => {
  // The answer is on the page, but nothing was written: it must not resolve (the dialog would close,
  // count and toast "Added to the decision and the hearing details" for an answer that is only here).
  it("rejects, and writes nothing, while an earlier draft waits to be restored or discarded", async () => {
    h.getDraft.mockResolvedValue({
      transcript: {},
      form_data: { notes: "<p>Notes from before</p>" },
      saved_at: new Date().toISOString(),
    });
    await mount([JUDGMENT]);
    await waitFor(() =>
      expect(document.body.textContent).toMatch(/Unsaved work found|Restore/)
    );
    let error: unknown;
    await answer("Reference", "ABC/123").catch((e) => {
      error = e;
    });
    expect(error).toBeInstanceOf(AnswerNotStoredError);
    expect((error as AnswerNotStoredError).reason).toBe("restore_pending");
    expect(h.put).not.toHaveBeenCalled();
    // Still on the page, for the judge to keep or lose when they restore or discard.
    expect(seen?.values.Reference).toBe("ABC/123");
  });

  it("rejects while the lookup for an earlier draft has not answered", async () => {
    h.getDraft.mockReturnValue(new Promise(() => undefined));
    await mount([JUDGMENT]);
    let error: unknown;
    await answer("Reference", "ABC/123").catch((e) => {
      error = e;
    });
    expect(error).toBeInstanceOf(AnswerNotStoredError);
    expect((error as AnswerNotStoredError).reason).toBe("checking");
    expect(h.put).not.toHaveBeenCalled();
  });
});

describe("applyStoredAnswers (DIAAT-543 AC 5.1.3)", () => {
  it("shows answers a decision restore stored as Details' own, and clears one given as null", async () => {
    await mount([JUDGMENT]);
    await answer("Reference", "NEW/1");
    await answer("Judge", "Judge Kept");
    const writes = h.put.mock.calls.length;

    act(() => {
      (seen as DecisionAnswers).applyStoredAnswers?.({
        Reference: "OLD/9",
        Judge: null,
      });
    });

    await waitFor(() => expect(seen?.values.Reference).toBe("OLD/9"));
    // Cleared, as the version had it: no prefill comes back over a question that was answered.
    expect(seen?.values.Judge).toBeUndefined();
    // Nothing is written at once: the restore has stored them; the autosave writes what the page holds.
    expect(h.put.mock.calls.length).toBe(writes);
  });
});

describe("applyStoredAnswers as the page goes", () => {
  it("lets a restore's hold go when the page unmounts before it renders, and the last save carries the answers", async () => {
    h.fetchTemplates.mockResolvedValue([JUDGMENT]);
    const view = render(
      <WorkspaceExtrasProvider>
        <DictationWorkspace layout="workspace" tab="decision">
          <Probe />
        </DictationWorkspace>
      </WorkspaceExtrasProvider>
    );
    await waitFor(() => expect(seen?.template).not.toBeNull());
    await answer("Reference", "NEW/1");
    const answers = seen as DecisionAnswers;
    let held: Promise<unknown> = Promise.resolve();

    act(() => {
      // A restore holds Details' saves until the page has the answers; the judge leaves at once.
      held = (answers.holdSaves ?? ((op) => op()))(async () => {
        await answers.applyStoredAnswers?.({ Reference: "OLD/9" });
      });
      view.unmount();
    });

    let released = false;
    void held.then(() => {
      released = true;
    });
    await waitFor(() => expect(released).toBe(true));
    // The save the page makes as it goes ran once the hold was let go, with the restored answer.
    await waitFor(() =>
      expect(lastWrite().template.values.Reference).toBe("OLD/9")
    );
  });
});

describe("applyStoredAnswers before Details has its template", () => {
  it("keeps the answers until the template is there, then shows them", async () => {
    let give: (templates: AvailableTemplate[]) => void = () => undefined;
    h.fetchTemplates.mockReturnValue(
      new Promise<AvailableTemplate[]>((resolve) => {
        give = resolve;
      })
    );
    render(
      <WorkspaceExtrasProvider>
        <DictationWorkspace layout="workspace" tab="decision">
          <Probe />
        </DictationWorkspace>
      </WorkspaceExtrasProvider>
    );
    await waitFor(() => expect(seen).not.toBeNull());
    expect(seen?.template).toBeNull();
    act(() => {
      (seen as DecisionAnswers).applyStoredAnswers?.({ Reference: "OLD/9" });
    });

    await act(async () => give([JUDGMENT]));

    await waitFor(() => expect(seen?.values.Reference).toBe("OLD/9"));
  });
});

describe("flush before a restore", () => {
  it("counts a settled Details with nothing in it as saved (nothing to write)", async () => {
    await mount([JUDGMENT]);
    await waitFor(() => expect(seen?.flush).toBeDefined());
    let result: boolean | undefined;
    await act(async () => {
      result = await (seen as DecisionAnswers).flush?.();
    });
    expect(result).toBe(true);
  });
});

describe("applyStoredAnswers while the saved work is still being looked for", () => {
  it("waits for it, so the answers are put on top of what was saved", async () => {
    let found: (draft: unknown) => void = () => undefined;
    h.getDraft.mockReturnValue(
      new Promise((resolve) => {
        found = resolve;
      })
    );
    await mount([JUDGMENT]);
    act(() => {
      (seen as DecisionAnswers).applyStoredAnswers?.({ Reference: "OLD/9" });
    });
    expect(seen?.values.Reference).toBeUndefined();

    await act(async () => found(null));

    await waitFor(() => expect(seen?.values.Reference).toBe("OLD/9"));
  });
});
