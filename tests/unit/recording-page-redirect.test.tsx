import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecordingPage from "@/app/recording/page";

// DIAAT-560b, D18: /recording goes to the Recordings list on Hearings once
// redesign_add_recording is on, and is the live page, with its fetch and its
// polling, while it is off.

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let flags: {
  redesignManageLoaded: boolean;
  redesignManageSettled: boolean;
  multiDayHearings: boolean;
  named: Record<string, boolean>;
};
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useRuntimeFlags: () => ({
    ...flags,
    maxRecordingSeconds: 4 * 3600,
    recordingLimitSeconds: null,
  }),
  useMultiDayHearings: () => false,
  useMaxRecordingSeconds: () => 4 * 3600,
  useRecordingLimitSeconds: () => null,
}));
vi.mock("@/providers/jurisdiction", () => ({
  useWording: () => (key: string) => key,
}));
vi.mock("@/components/recording/jobs-table/filterable-jobs-section", () => ({
  FilterableJobsSection: ({ title }: { title: string }) => <h2>{title}</h2>,
}));

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  replace.mockReset();
  flags = {
    redesignManageLoaded: true,
    redesignManageSettled: true,
    multiDayHearings: false,
    named: {},
  };
  fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ hearings: [] }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/recording");
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("/recording", () => {
  it("is the live page while redesign_add_recording is off", () => {
    flags.named = { redesign_add_recording: false };
    render(<RecordingPage />);

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Audio file input")).toBeTruthy();
  });

  it("goes to the Recordings list on Hearings once it is on, keeping the query, and renders none of the old page", () => {
    flags.named = { redesign_add_recording: true };
    window.history.replaceState(null, "", "/recording?x=1");
    render(<RecordingPage />);

    expect(replace).toHaveBeenCalledWith("/hearings?type=recording&x=1");
    expect(screen.queryByLabelText("Audio file input")).toBeNull();
    // AC-X15: nothing of the old page exists while redirecting.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps a chosen file when the redesign is turned on while the page is open", async () => {
    flags.named = { redesign_add_recording: false };
    const { rerender } = render(<RecordingPage />);
    await userEvent.upload(
      screen.getByLabelText("Audio file input"),
      new File(["a"], "day-one.mp3", { type: "audio/mpeg" })
    );
    await screen.findByText(/day-one\.mp3/);

    flags = { ...flags, named: { redesign_add_recording: true } };
    rerender(<RecordingPage />);
    expect(screen.getByText(/day-one\.mp3/)).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("waits for the flags to be read: the old page shows until then", () => {
    flags = {
      redesignManageLoaded: false,
      redesignManageSettled: false,
      multiDayHearings: false,
      named: {},
    };
    render(<RecordingPage />);

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Audio file input")).toBeTruthy();
  });
});
