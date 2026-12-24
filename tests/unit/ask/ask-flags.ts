import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * The state the Ask layout tests share: the two flags the slot reads and a controllable
 * `matchMedia` (the 1100 px breakpoint and reduced motion). No component is imported here, so a
 * hoisted `vi.mock("@/providers/runtime-flags", ...)` can load it without a cycle.
 */
export const flags = { assistant: true, workspace: true };

export function askFlagsMock() {
  return {
    useHearingAssistant: () => flags.assistant,
    useHearingWorkspace: () => flags.workspace,
  };
}

/** The hearing in view: the workspace holds the recording's hearing, whose id can be its own. */
export const day = {
  id: "day-1",
  hearingDate: "2026-01-15",
  status: "COMPLETED",
  segments: [
    {
      id: "s1",
      speaker: "Judge",
      startTime: 3,
      duration: 4,
      text: "When did you leave?",
    },
    {
      id: "s2",
      speaker: "Witness",
      startTime: 8,
      duration: 5,
      text: "In March.",
    },
  ],
};
export const page = {
  hearingId: "h1",
  days: [day] as unknown[],
  failed: new Set<string>(),
  dictating: false,
  push: vi.fn(),
};

/** For `vi.mock("@/components/workspace/workspace-context", ...)`. */
export function askWorkspaceMock() {
  return {
    useWorkspace: () => ({
      hearingId: page.hearingId,
      caseReference: "PA/05217/2025",
      hearing: { id: "recording-1", days: page.days },
      state: { failedDayIds: page.failed },
    }),
  };
}

export const askTranscriptsMock = () => ({
  useTranscripts: () => ({ isRecording: page.dictating }),
});
export const askJurisdictionMock = () => ({
  useJurisdiction: () => ({ current: { code: "IAC" } }),
});
export const askNavigationMock = () => ({
  useRouter: () => ({ push: page.push }),
});

export const media = {
  narrow: false,
  calm: false,
  listeners: new Set<() => void>(),
};

export function setNarrow(value: boolean) {
  media.narrow = value;
  act(() => {
    for (const l of media.listeners) l();
  });
}

export function stubMedia() {
  media.narrow = false;
  media.calm = false;
  media.listeners.clear();
  flags.assistant = true;
  flags.workspace = true;
  page.days = [day];
  page.failed = new Set();
  page.dictating = false;
  page.push.mockReset();
  // jsdom has none; the conversation scrolls its newest question into view.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        if (query === "(max-width: 1100px)") return media.narrow;
        if (query === "(prefers-reduced-motion: reduce)") return media.calm;
        return false;
      },
      media: query,
      addEventListener: (_: string, l: () => void) => media.listeners.add(l),
      removeEventListener: (_: string, l: () => void) =>
        media.listeners.delete(l),
    }))
  );
}
