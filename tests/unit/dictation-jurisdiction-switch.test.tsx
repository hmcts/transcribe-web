import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LiveDictation from "@/components/audio/dictation/dictation";
import type { SectionedTranscript } from "@/components/audio/dictation/types";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";

// A jurisdiction switch reloads the tab. Standing alone (as /speech-demo did) nothing LiveDictation
// holds is saved, so it stops the switch while it holds a transcript or a
// recording. Embedded in the record page, which saves its draft before a switch,
// it leaves the switch to that page.

const speech = vi.hoisted(() => ({ health: "idle" }));
vi.mock("@/hooks/use-realtime-transcription", () => ({
  useRealtimeTranscription: () => ({
    segments: [],
    error: null,
    session: { health: speech.health, totalCollapses: 0 },
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  }),
}));

vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: () => <div data-testid="transcript-editor" />,
}));

vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => false,
}));

vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));

vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: null, loading: false }),
}));

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);

const TRANSCRIPT: SectionedTranscript = {
  background: [
    {
      speaker: "Judge",
      text: "This is the appeal of the appellant.",
      timestamp: "10:00:00",
      timestampMs: 0,
    },
  ],
  evidence: [],
  facts: [],
};

afterEach(() => {
  speech.health = "idle";
  vi.clearAllMocks();
});

describe("LiveDictation standing alone during a jurisdiction switch", () => {
  it("lets the switch through when there is nothing to lose", async () => {
    render(<LiveDictation />);

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops the switch while it holds a transcript", async () => {
    render(<LiveDictation initialSectionedTranscript={TRANSCRIPT} />);

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });

  it("stops the switch while recording", async () => {
    speech.health = "connected";
    render(<LiveDictation />);

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
  });

  it("leaves the switch to an embedder that takes the transcript", async () => {
    speech.health = "connected";
    render(
      <LiveDictation
        initialSectionedTranscript={TRANSCRIPT}
        onTranscriptChange={vi.fn()}
      />
    );

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops guarding once it unmounts", async () => {
    const view = render(
      <LiveDictation initialSectionedTranscript={TRANSCRIPT} />
    );
    view.unmount();

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});

describe("LiveDictation standing alone", () => {
  it("has no hearing form or submission: the IAC hearing form is retired", () => {
    render(<LiveDictation />);

    expect(screen.queryByText(/hearing details/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /submit/i })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Start recording" })
    ).toBeTruthy();
  });
});
