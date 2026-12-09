import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LiveDictation from "@/components/audio/dictation/dictation";
import type { DictationFormValues } from "@/components/audio/dictation/formData";
import type { SectionedTranscript } from "@/components/audio/dictation/types";

vi.mock("@/hooks/use-realtime-transcription", () => ({
  useRealtimeTranscription: () => ({
    segments: [],
    error: null,
    session: { health: "idle", totalCollapses: 0 },
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  }),
}));

const HEARING = vi.hoisted(
  (): DictationFormValues => ({
    caseId: "PA/00001/2026",
    documentType: "Decision",
    location: "Example Hearing Centre",
    locationOther: "",
    jurisdiction: "First-tier Tribunal Immigration and Asylum Chamber",
    hearingDate: "2026-01-05",
    judgeName: "Judge Example",
    hearingType: "no_hearing_papers",
    appellantName: "A Example",
    appellantRepType: "",
    appellantRepDetails: "",
    respondent: "The Secretary of State for the Home Department",
    respondentRepType: "",
    respondentRepName: "",
    anonymityOrder: "not_sought",
    appealableDecisionDate: "2025-12-01",
    legalIssues: ["credibility"],
  })
);
const form = vi.hoisted(() => ({ props: null as any }));
vi.mock("@/components/audio/dictation/dictation-form-container", () => ({
  default: (props: any) => {
    form.props = props;
    return (
      <div ref={props.formScrollContainerRef} data-testid="hearing-details">
        <input id="caseId" aria-label="Case number" />
        <button type="button" onClick={() => props.onFormStateChange(HEARING)}>
          Fill in the hearing details
        </button>
        <button type="button" onClick={props.onSaveTranscript}>
          Submit hearing
        </button>
      </div>
    );
  },
}));
vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: () => <div data-testid="transcript-editor" />,
}));

const mockSubmitDictation = vi.hoisted(() => vi.fn());
vi.mock("@/lib/dictation-submission", () => ({
  submitDictation: mockSubmitDictation,
}));
const mockSubmitHearingToast = vi.hoisted(() => vi.fn());
vi.mock("@/components/notifications/submitting-hearing", () => ({
  default: mockSubmitHearingToast,
}));
const mockToast = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: mockToast }));
const mockPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => false,
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: null, loading: false }),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
const viewport = vi.hoisted(() => ({ widthPx: 1440 }));
vi.mock("@/hooks/use-media-query", () => {
  const matches = (query: string) => {
    const minWidth = /^\(min-width: (\d+)px\)$/.exec(query);
    return minWidth !== null && viewport.widthPx >= Number(minWidth[1]);
  };
  return { useMediaQuery: matches, default: matches };
});

const TRANSCRIPT: SectionedTranscript = {
  background: [
    {
      speaker: "Judge",
      text: "The appeal is allowed.",
      timestamp: "10:00:00",
      timestampMs: 0,
    },
  ],
  evidence: [],
  facts: [],
};

const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Submit hearing" }));
const fillIn = () =>
  fireEvent.click(
    screen.getByRole("button", { name: "Fill in the hearing details" })
  );

afterEach(() => {
  viewport.widthPx = 1440;
});

describe("submitting the hearing from LiveDictation", () => {
  it("highlights what is missing, names the first three, and moves focus to the first", () => {
    render(<LiveDictation initialSectionedTranscript={TRANSCRIPT} />);

    submit();

    expect(mockToast.error).toHaveBeenCalledWith(
      "Please review the highlighted fields: Case number is required; Hearing location is required; Judge name is required"
    );
    expect(form.props.formErrors).toEqual({
      caseId: "Case number is required",
      location: "Hearing location is required",
      judgeName: "Judge name is required",
      anonymityOrder: "Anonymity order is required",
      appellantName: "Appellant name is required",
      respondent: "Respondent is required",
      hearingType: "Hearing type is required",
      appealableDecisionDate: "Appealable decision date is required",
      legalIssues: "Select at least one legal issue relevant to the case",
      documentType: "Document type is required",
    });
    expect(document.activeElement).toBe(screen.getByLabelText("Case number"));
    expect(mockSubmitDictation).not.toHaveBeenCalled();
    expect(mockSubmitHearingToast).not.toHaveBeenCalled();
  });

  it("submits the details with the transcript, then opens the decisions", async () => {
    let finish!: (data: unknown) => void;
    mockSubmitDictation.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<LiveDictation initialSectionedTranscript={TRANSCRIPT} />);
    submit();
    fillIn();

    submit();

    expect(form.props.formErrors).toEqual({});
    expect(mockSubmitDictation).toHaveBeenCalledWith(
      { form_data: HEARING, messages: TRANSCRIPT },
      { mode: "mic" }
    );
    expect(mockSubmitHearingToast).toHaveBeenCalledWith(expect.any(Promise));
    expect(form.props.isSubmitting).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();

    const submission = mockSubmitHearingToast.mock.lastCall?.[0];
    await act(async () => {
      finish({ transcription_id: "t-1" });
      await submission;
    });

    await expect(submission).resolves.toEqual({ transcription_id: "t-1" });
    expect(mockPush).toHaveBeenCalledWith("/decisions");
    expect(form.props.isSubmitting).toBe(false);
  });

  it("stays on the page, ready to submit again, when the submission fails", async () => {
    const unavailable = new Error("The service is unavailable.");
    mockSubmitDictation.mockRejectedValueOnce(unavailable);
    render(<LiveDictation initialSectionedTranscript={TRANSCRIPT} />);
    fillIn();

    submit();

    const submission = mockSubmitHearingToast.mock.lastCall?.[0];
    await act(async () => {
      await expect(submission).rejects.toBe(unavailable);
    });
    expect(form.props.isSubmitting).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe("the hearing details beside the transcript", () => {
  it("scroll with the wheel over the space beside them, by pixels, lines or pages", () => {
    render(<LiveDictation />);
    const details = screen.getByTestId("hearing-details");
    const scrollBy = vi.fn();
    Object.assign(details, { scrollBy });
    Object.defineProperty(details, "clientHeight", { value: 480 });
    const beside = screen
      .getByRole("complementary")
      .querySelector('[aria-hidden="true"]') as HTMLElement;

    fireEvent.wheel(beside, { deltaY: 30, deltaMode: 0 });
    fireEvent.wheel(beside, { deltaY: 3, deltaMode: 1 });
    fireEvent.wheel(beside, { deltaY: -1, deltaMode: 2 });
    fireEvent.wheel(beside, { deltaY: 0, deltaMode: 1 });

    expect(scrollBy.mock.calls).toEqual([
      [{ top: 30, behavior: "auto" }],
      [{ top: 48, behavior: "auto" }],
      [{ top: -480, behavior: "auto" }],
    ]);
  });

  it("sit beside the transcript on a screen 1280 px wide", () => {
    viewport.widthPx = 1280;
    render(<LiveDictation />);

    expect(
      within(screen.getByRole("complementary")).getByTestId("hearing-details")
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Hearing details" })
    ).toBeNull();
  });

  it("open in a sheet on a narrower screen", async () => {
    viewport.widthPx = 1279;
    render(<LiveDictation />);
    expect(screen.queryByTestId("hearing-details")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Hearing details" }));

    const sheet = await screen.findByRole("dialog", {
      name: "Hearing details",
    });
    expect(
      within(sheet).getByText("Complete required fields before submitting.")
    ).toBeTruthy();
    expect(within(sheet).getByTestId("hearing-details")).toBeTruthy();
  });

  it("are not offered where the page has its own form", () => {
    viewport.widthPx = 1279;
    render(<LiveDictation hideForm />);

    expect(
      screen.queryByRole("button", { name: "Hearing details" })
    ).toBeNull();
    expect(screen.queryByTestId("hearing-details")).toBeNull();
  });
});
