import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { useDayLoading } from "@/components/workspace/transcript/hooks/use-day-loading";
import type { TranscriptionJob } from "@/lib/recording/types";

// DIAAT-557 (workspace-5): per-day lazy transcript load (DIAAT-457), shared by the legacy page and
// the Transcript tab.

const job = (id: string): TranscriptionJob => ({
  id,
  caseReference: "PA/00001/2026",
  tribunal: "First-tier Tribunal",
  audioFileName: `${id}.mp3`,
  uploadedAt: "2026-11-10T09:00:00Z",
  status: "COMPLETED",
  segments: [],
});

let fetchMock: ReturnType<typeof vi.fn>;
let applyJob: Mock<(job: TranscriptionJob) => void>;
let setFailedDayIds: Mock<
  React.Dispatch<React.SetStateAction<ReadonlySet<string>>>
>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  applyJob = vi.fn<(job: TranscriptionJob) => void>();
  setFailedDayIds =
    vi.fn<React.Dispatch<React.SetStateAction<ReadonlySet<string>>>>();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const setup = () =>
  renderHook(() => useDayLoading({ applyJob, setFailedDayIds }));

describe("loadTranscript", () => {
  it("reads the day's job without caching, and gives it to the page", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-2") }),
    });
    const { result } = setup();

    await act(() => result.current.loadTranscript("day-2"));

    expect(fetchMock.mock.calls[0][0]).toBe("/api/jobs/day-2");
    expect(fetchMock.mock.calls[0][1].cache).toBe("no-store");
    expect(applyJob).toHaveBeenCalledWith(job("day-2"));
    expect(result.current.loadingShown.size).toBe(0);
    expect(result.current.loadingDayIds.current.size).toBe(0);
  });

  it("says a day is loading while it is, and reads it once however often it is asked", async () => {
    const answer = Promise.withResolvers<unknown>();
    fetchMock.mockImplementation(() => answer.promise);
    const { result } = setup();

    let first: Promise<void>;
    act(() => {
      first = result.current.loadTranscript("day-2");
    });
    expect(result.current.loadingShown.has("day-2")).toBe(true);
    await act(() => result.current.loadTranscript("day-2"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    answer.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-2") }),
    });
    await act(() => first);
    expect(result.current.loadingShown.has("day-2")).toBe(false);
  });

  it("marks the day as failed on an error status, a missing job or a network error", async () => {
    const { result } = setup();
    for (const answer of [
      () => Promise.resolve({ ok: false, status: 500, json: () => ({}) }),
      () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({}),
        }),
      () => Promise.reject(new Error("offline")),
    ]) {
      setFailedDayIds.mockClear();
      fetchMock.mockImplementationOnce(answer);
      await act(() => result.current.loadTranscript("day-2"));
      expect(setFailedDayIds).toHaveBeenCalledTimes(1);
      const update = setFailedDayIds.mock.calls[0][0] as (
        ids: ReadonlySet<string>
      ) => ReadonlySet<string>;
      expect([...update(new Set(["day-9"]))]).toEqual(["day-9", "day-2"]);
    }
    expect(applyJob).not.toHaveBeenCalled();
    expect(result.current.loadingShown.size).toBe(0);
  });

  it("takes a day the search already downloaded instead of reading it again (one audit row)", async () => {
    const { result } = setup();
    result.current.takeSearchedJobRef.current = (dayId) =>
      dayId === "day-2" ? job("day-2") : undefined;

    await act(() => result.current.loadTranscript("day-2"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(applyJob).toHaveBeenCalledWith(job("day-2"));

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-3") }),
    });
    await act(() => result.current.loadTranscript("day-3"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
