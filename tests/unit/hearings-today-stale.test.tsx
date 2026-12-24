import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-549b, D29: Today with the real hearing list and the summary API. One
// failed later read of the summary (a transient 5xx on a poll) keeps the rows
// of the last good read and says that the recordings may be out of date: it is
// not "everything failed", and it does not blame the dictations.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (p: string) =>
      ["app.access", "dictation.use", "recording.own", "hearing.own"].includes(
        p
      ),
  }),
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { name: "Immigration and Asylum Chamber" },
    hasHearingRecordings: true,
    wording: (key: string) => key,
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
  useRedesignFlag: (name: string) => name === "redesign_hearings",
  useRuntimeFlags: () => ({ redesignManageLoaded: true }),
  useHearingWorkspace: () => false,
  useDecisionTab: () => false,
}));
const refreshMetadata = vi.fn(async () => undefined);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    transcriptsMetadata: [],
    isLoading: false,
    metadataError: false,
    refreshMetadata,
  }),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: { email: "alice.smith@example.test" } }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: vi.fn(async () => null),
}));
const recordingFetch = vi.fn();
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: (...args: unknown[]) => recordingFetch(...args),
}));
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  apiClient: { request: (...args: unknown[]) => request(...args) },
}));

import { TodayPage } from "@/components/hearings/today/today-page";
import { SUMMARY_POLL_INTERVAL_MS } from "@/lib/hearings/use-hearing-summary";

const hearing = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: "hearing",
  case_reference: `PA/0000${id}/2026`,
  created_at: "2026-12-10T09:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
  last_activity_at: "2026-12-16T15:30:00Z",
  hearing_date: "2026-12-09",
  template: null,
  notes: null,
  status: "transcribing",
  recording: {
    state: "processing",
    days: 1,
    days_complete: 0,
    days_failed: 0,
    days_processing: 1,
    progress_percent: 30,
    duration_seconds: 60,
    passages_to_check: null,
  },
  decision: { state: "none", missing: null, source: null },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-12-17T09:30:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  request.mockReset();
  recordingFetch.mockReset();
  recordingFetch.mockImplementation(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ hearings: [] }),
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Today with the hearing summary", () => {
  it("keeps the open hearings beside a notice about the recordings when a later read fails", async () => {
    request.mockResolvedValueOnce({
      data: { items: [hearing("1")], total: 1, limit: 100, offset: 0 },
      status: 200,
    });
    request.mockResolvedValue({ error: "boom", status: 503 });
    render(<TodayPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getAllByText("PA/00001/2026").length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();

    // The poll while the hearing transcribes fails once.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("couldn't load your recordings");
    expect(alert.textContent).not.toContain("dictations");
    // The last good rows are still there, under the same heading.
    expect(screen.getAllByText("PA/00001/2026").length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("heading", { name: "Your open hearings" }).length
    ).toBeGreaterThan(0);
  });
});
